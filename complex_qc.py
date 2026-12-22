"""Scientific checks for predicted protein–glycoside complexes.

All scientific inputs are explicit: reference SMILES, user-defined geometric
constraints, and the predictor's native confidence file.  This module never
downloads data, changes structures, or invents missing measurements.
"""
import csv
import hashlib
import json
import math
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

ID_RE = re.compile(r"^[A-Za-z0-9_.-]+$")
AA = set("ALA ARG ASN ASP CYS GLN GLU GLY HIS ILE LEU LYS MET PHE PRO SER THR TRP TYR VAL".split())
WATER = {"HOH", "WAT", "DOD", "H2O"}
MANIFEST_COLUMNS = ("sample_id", "enzyme_id", "substrate_id", "predictor", "structure_path")
MANIFEST_OPTIONAL = ("confidence_path", "ligand_selector", "ligand_chain", "ligand_resname", "ligand_resseq", "replicate", "notes")
ALIAS_GROUPS = {
    "ranking_score": ("ranking_score", "ranking"),
    "aggregate_score": ("aggregate_score", "aggregate"),
    "confidence_score": ("confidence_score", "overall_confidence"),
    "ptm": ("ptm",),
    "iptm": ("iptm",),
    "ligand_iptm": ("ligand_iptm", "ligandiptm", "lig_iptm", "lig_iptm", "ligand_interface_ptm"),
    "protein_iptm": ("protein_iptm", "proteiniptm", "protein_interface_ptm"),
    "complex_plddt": ("complex_plddt", "complex_ptm_plddt"),
    "complex_iplddt": ("complex_iplddt",),
    "ligand_plddt": ("ligand_plddt", "ligand_avg_plddt"),
    "protein_plddt": ("protein_plddt",),
    "complex_pde": ("complex_pde",),
    "complex_ipde": ("complex_ipde",),
    "pae": ("pae",),
    "pde": ("pde",),
}
NORMALIZED_ALIAS = {re.sub(r"[^a-z0-9]", "", k.lower()): v for v, names in ALIAS_GROUPS.items() for k in names}


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(float(v))


def _json_text(obj):
    return json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n"


def _write(o, port, text):
    Path(o[port]).write_text(text, encoding="utf-8")


def _read_json(path, label="JSON"):
    def bad_constant(value):
        raise ValueError("不允许非有限 JSON 数值 " + value)
    try:
        return json.loads(Path(path).read_text(encoding="utf-8-sig"), parse_constant=bad_constant)
    except (OSError, ValueError) as e:
        raise ValueError(f"{label} 无效: {e}") from e


def _read_tsv(path, required, optional=()):
    allowed = set(required) | set(optional)
    try:
        f = Path(path).open(encoding="utf-8-sig", newline="")
    except OSError as e:
        raise ValueError(f"无法读取表格 {path}: {e}") from e
    with f:
        reader = csv.DictReader(f, delimiter="\t")
        if not reader.fieldnames:
            raise ValueError("表格为空或缺少表头")
        if len(reader.fieldnames) != len(set(reader.fieldnames)):
            raise ValueError("表头包含重复列")
        unknown = set(reader.fieldnames) - allowed
        if unknown:
            raise ValueError("未知列 " + ", ".join(sorted(unknown)))
        missing = set(required) - set(reader.fieldnames)
        if missing:
            raise ValueError("缺少列 " + ", ".join(sorted(missing)))
        rows = []
        for line_no, row in enumerate(reader, 2):
            if None in row and row[None]:
                raise ValueError(f"第 {line_no} 行比表头多出列")
            row = {k: (v.strip() if isinstance(v, str) else "") for k, v in row.items() if k is not None}
            if not any(row.values()):
                continue
            for col in required:
                if not row.get(col):
                    raise ValueError(f"第 {line_no} 行缺少必填值 {col}")
            rows.append((line_no, row))
    if not rows:
        raise ValueError("表格没有数据行")
    return rows


def _check_id(label, value):
    if not isinstance(value, str) or value in (".", "..") or not ID_RE.fullmatch(value) or len(value) > 100:
        raise ValueError(f"{label} 须为字母、数字或 _.-，且不超过 100 字符: {value!r}")
    return value


def _abs_path(value, label, must_exist=True):
    if not value:
        raise ValueError(label + " 不能为空")
    try:
        p = Path(value).expanduser()
    except (TypeError, ValueError) as e:
        raise ValueError(label + " 不是有效路径") from e
    if not p.is_absolute():
        raise ValueError(label + " 须为执行主机可访问的绝对路径: " + str(value))
    p = p.resolve()
    if must_exist and not p.is_file():
        raise ValueError(label + " 不存在或不是文件: " + str(p))
    return str(p)


def intake(i, o, p, s):
    rows = _read_tsv(i["manifest"], MANIFEST_COLUMNS, MANIFEST_OPTIONAL)
    seen, records = set(), []
    notes = []
    for line_no, row in rows:
        try:
            sid = _check_id("sample_id", row["sample_id"])
            if sid in seen:
                raise ValueError("重复 sample_id: " + sid)
            seen.add(sid)
            _check_id("enzyme_id", row["enzyme_id"])
            _check_id("substrate_id", row["substrate_id"])
            _check_id("predictor", row["predictor"])
            structure = _abs_path(row["structure_path"], "structure_path")
            if Path(structure).suffix.lower() not in (".cif", ".mmcif", ".pdb"):
                raise ValueError("结构仅支持 mmCIF (.cif/.mmcif) 或 PDB")
            rec = {k: row.get(k, "") for k in ("sample_id", "enzyme_id", "substrate_id", "predictor")}
            rec["structure_path"] = structure
            rec["replicate"] = row.get("replicate", "")
            rec["notes"] = row.get("notes", "")
            conf = row.get("confidence_path", "")
            rec["confidence_path"] = _abs_path(conf, "confidence_path") if conf else ""
            if rec["confidence_path"] and Path(rec["confidence_path"]).suffix.lower() not in (".json", ".npz"):
                raise ValueError("confidence_path 仅支持 JSON 或 NPZ")
            if row.get("ligand_selector", ""):
                rec["ligand_selector"] = row["ligand_selector"]
            for k in ("ligand_chain", "ligand_resname"):
                if row.get(k):
                    rec[k] = row[k]
            if row.get("ligand_resseq", ""):
                rec["ligand_resseq"] = int(row["ligand_resseq"])
            records.append(rec)
        except (ValueError, TypeError) as e:
            raise ValueError(f"manifest 第 {line_no} 行: {e}") from e
    pairs = defaultdict(lambda: {"total": 0, "predictors": Counter()})
    for rec in records:
        key = rec["enzyme_id"] + " / " + rec["substrate_id"]
        pairs[key]["total"] += 1
        pairs[key]["predictors"][rec["predictor"]] += 1
    for key, stat in pairs.items():
        if len(stat["predictors"]) < 2:
            notes.append(f"{key}: 仅含一个预测器，无法体现跨预测器比较")
        if len(set(stat["predictors"].values())) > 1:
            notes.append(f"{key}: 各预测器样本数不均衡 {dict(stat['predictors'])}")
    result = {
        "schema": "helixflow.complex-manifest/v1",
        "source_name": Path(i["manifest"]).name,
        "source_sha256": hashlib.sha256(Path(i["manifest"]).read_bytes()).hexdigest(),
        "counts": {"samples": len(records), "pairs": len(pairs), "by_pair": dict(pairs)},
        "records": records,
        "warnings": notes,
    }
    _write(o, "manifest", _json_text(result))
    summary = ["# 复合物预测清单", "", f"样本 **{len(records)}** · 酶–底物对 **{len(pairs)}**", "", "| 酶 / 底物 | 总数 | 预测器计数 |", "|---|---:|---|"]
    for key, stat in sorted(pairs.items()):
        summary.append(f"| {key} | {stat['total']} | " + "；".join(f"{k}: {v}" for k, v in sorted(stat["predictors"].items())) + " |")
    summary += ["", "路径与重复 ID 已校验；不评估预测质量。"]
    if notes:
        summary += [""] + ["注意：" + n for n in notes]
    _write(o, "summary", "\n".join(summary) + "\n")


def _rdkit():
    try:
        from rdkit import Chem, RDLogger
        from rdkit.Chem import rdMolDescriptors, Descriptors
        RDLogger.DisableLog("rdApp.warning")
        return Chem, rdMolDescriptors, Descriptors
    except ImportError as e:
        raise RuntimeError("缺少 RDKit；请将执行端 python 指向已安装 RDKit 的专家环境") from e


def _reference_library(path):
    rows = _read_tsv(path, ("substrate_id", "name", "smiles"), ("ligand_chain", "ligand_resname", "ligand_resseq"))
    Chem, rdMolDescriptors, Descriptors = _rdkit()
    refs, seen = {}, set()
    for line_no, row in rows:
        try:
            sid = _check_id("substrate_id", row["substrate_id"])
            if sid in seen:
                raise ValueError("重复 substrate_id " + sid)
            seen.add(sid)
            mol = Chem.MolFromSmiles(row["smiles"])
            if mol is None:
                raise ValueError("RDKit 无法解析 SMILES")
            frags = Chem.GetMolFrags(mol)
            if len(frags) != 1:
                raise ValueError("SMILES 须为单一分子；请先去除盐、溶剂或重复组分")
            Chem.RemoveHs(mol)
            ref = {
                "substrate_id": sid, "name": row["name"],
                "smiles_input": row["smiles"],
                "canonical_smiles": Chem.MolToSmiles(mol, canonical=True, isomericSmiles=True),
                "formula": rdMolDescriptors.CalcMolFormula(mol),
                "molecular_weight": round(Descriptors.MolWt(mol), 5),
                "formal_charge": Chem.GetFormalCharge(mol),
                "heavy_atoms": mol.GetNumHeavyAtoms(),
                "ligand_chain": row.get("ligand_chain", ""),
                "ligand_resname": row.get("ligand_resname", ""),
                "ligand_resseq": int(row["ligand_resseq"]) if row.get("ligand_resseq", "") else None,
            }
            refs[sid] = ref
        except (ValueError, TypeError) as e:
            raise ValueError(f"ligandLibrary 第 {line_no} 行: {e}") from e
    return refs


def _parse_selector(text):
    if not isinstance(text, str) or not text.strip():
        raise ValueError("ligand selector 为空")
    parts = text.strip().split(":")
    if len(parts) not in (3, 4):
        raise ValueError("配体选择器应为 CHAIN:RESNAME:RESSEQ 或 CHAIN:RESNAME:RESSEQ:ICODE")
    chain, resname, resseq = parts[:3]
    try:
        seqno = int(resseq)
    except ValueError as e:
        raise ValueError("配体选择器 RESSEQ 须为整数") from e
    return {"chain": chain, "resname": resname, "resseq": seqno, "icode": parts[3] if len(parts) == 4 else ""}


def _selector_text(sel):
    if not sel.get("chain"):
        return ""
    return f"{sel['chain']}:{sel['resname']}:{sel['resseq']}" + (":" + sel["icode"] if sel.get("icode") else "")


def _resolve_selector(rec, ref=None):
    if rec.get("ligand_selector"):
        return _parse_selector(rec["ligand_selector"])
    ref = ref or {}
    chain = rec.get("ligand_chain") or ref.get("ligand_chain") or ""
    resname = rec.get("ligand_resname") or ref.get("ligand_resname") or ""
    resseq = rec.get("ligand_resseq", ref.get("ligand_resseq"))
    if resname and resseq is not None:
        return {"chain": chain, "resname": resname, "resseq": int(resseq), "icode": ""}
    if chain or resname or resseq is not None:
        return {"chain": chain, "resname": resname, "resseq": int(resseq) if resseq is not None else None, "icode": ""}
    raise ValueError("未指定配体选择器；请在清单或 ligandLibrary 给出 chain/resname/resseq")


def _gemmi():
    try:
        import gemmi
        return gemmi
    except ImportError as e:
        raise RuntimeError("缺少 Gemmi；请将执行端 python 指向已安装 gemmi 的专家环境") from e


def _read_structure(path):
    gemmi = _gemmi()
    try:
        st = gemmi.read_structure(str(path))
        if len(st) == 0:
            raise ValueError("结构中无模型")
        return st
    except Exception as e:
        raise ValueError(f"结构解析失败: {e}") from e


def _icode(res):
    c = res.seqid.icode
    return "" if c in ("", " ", "\0", ".", "?") else c


def _find_ligand_residue(st, selector):
    if not selector.get("resname"):
        raise ValueError("配体选择器缺少 RESNAME")
    matches = []
    for chain in st[0]:
        if selector.get("chain") and chain.name != selector["chain"]:
            continue
        for res in chain:
            if res.name.upper() != str(selector["resname"]).upper():
                continue
            if selector.get("resseq") is not None and res.seqid.num != int(selector["resseq"]):
                continue
            if selector.get("icode") and _icode(res) != selector["icode"]:
                continue
            matches.append((chain.name, res))
    if not matches:
        raise ValueError("未找到目标配体 " + _selector_text(selector))
    if len(matches) > 1:
        places = ", ".join(f"{c}:{r.seqid.num}{_icode(r)}" for c, r in matches)
        raise ValueError("配体选择器命中多个残基，请补全 CHAIN:RESNAME:RESSEQ:ICODE: " + places)
    return matches[0]


def _element(atom):
    name = getattr(atom.element, "name", "")
    if name and name not in ("X", "D"):
        return name
    raw = re.sub(r"[^A-Za-z]", "", atom.name)
    if not raw:
        raise ValueError("原子元素未知: " + atom.name)
    two = raw[:2].capitalize()
    return two if two in ("Cl", "Br", "Si", "Se", "Fe", "Zn", "Mg", "Mn", "Ca", "Na", "Cu", "Co", "Ni", "Cd", "Hg", "Pt") else raw[0].upper()


def _extract_ligand(path, selector):
    st = _read_structure(path)
    chain_name, res = _find_ligand_residue(st, selector)
    atoms = []
    for a in res:
        el = _element(a)
        if el.upper() in ("H", "D"):
            continue
        pos = a.pos
        if not all(math.isfinite(float(v)) for v in (pos.x, pos.y, pos.z)):
            raise ValueError("配体含非有限坐标: " + a.name)
        atoms.append({"name": a.name, "element": el, "z": int(a.element.atomic_number) if a.element.atomic_number > 0 else _periodic_z(el), "pos": [float(pos.x), float(pos.y), float(pos.z)]})
    if not atoms:
        raise ValueError("目标配体没有重原子")
    return {"chain": chain_name, "resname": res.name, "resseq": res.seqid.num, "icode": _icode(res), "heavy_atom_count": len(atoms), "atoms": atoms}


def _periodic_z(symbol):
    # Only needed when a format omits element columns; covers common ligand elements.
    table = {"H": 1, "D": 1, "C": 6, "N": 7, "O": 8, "F": 9, "P": 15, "S": 16, "CL": 17, "BR": 35, "I": 53, "B": 5, "SI": 14, "SE": 34}
    if symbol.upper() not in table:
        raise ValueError("无法确定元素原子序数: " + symbol)
    return table[symbol.upper()]


def _ligand_graph(atoms, Chem):
    pt = Chem.GetPeriodicTable()
    rw = Chem.RWMol()
    for a in atoms:
        atom = Chem.Atom(int(a["z"]))
        atom.SetNoImplicit(True)
        rw.AddAtom(atom)
    bonds = []
    coords = [a["pos"] for a in atoms]
    for i in range(len(atoms)):
        ri = float(pt.GetRcovalent(int(atoms[i]["z"])))
        for j in range(i + 1, len(atoms)):
            rj = float(pt.GetRcovalent(int(atoms[j]["z"])))
            d = math.dist(coords[i], coords[j])
            if 0.4 <= d <= ri + rj + 0.45:
                rw.AddBond(i, j, Chem.BondType.SINGLE)
                bonds.append((i, j, d))
    return rw.GetMol(), bonds


def _ligand_qc_one(rec, ref, raw_atoms, d):
    Chem, _, _ = _rdkit()
    try:
        ref_mol = Chem.MolFromSmiles(ref["smiles_input"])
        ref_mol = Chem.RemoveHs(ref_mol)
        atoms = raw_atoms["atoms"]
        info = {k: d[k] for k in ("chain", "resname", "resseq", "icode", "heavy_atom_count")}
        info["selector"] = _selector_text({"chain": d["chain"], "resname": d["resname"], "resseq": d["resseq"], "icode": d["icode"]})
        base = {"sample_id": rec["sample_id"], "enzyme_id": rec["enzyme_id"], "substrate_id": rec["substrate_id"], "predictor": rec["predictor"], "ligand": info}
        if len(atoms) != ref_mol.GetNumAtoms():
            return dict(base, status="FAIL_CONNECTIVITY", connectivity_match=False, stereo_match=None, reference_canonical_smiles=ref["canonical_smiles"], predicted_canonical_smiles=None, notes=[f"重原子数不匹配：参考 {ref_mol.GetNumAtoms()}，结构 {len(atoms)}"])
        pred_graph, bond_lengths = _ligand_graph(atoms, Chem)
        ref_graph = Chem.RWMol()
        for a in ref_mol.GetAtoms():
            qa = Chem.Atom(a.GetAtomicNum())
            qa.SetNoImplicit(True)
            ref_graph.AddAtom(qa)
        for b in ref_mol.GetBonds():
            ref_graph.AddBond(b.GetBeginAtomIdx(), b.GetEndAtomIdx(), Chem.BondType.SINGLE)
        ref_graph = ref_graph.GetMol()
        if sorted(a["z"] for a in atoms) != sorted(a.GetAtomicNum() for a in ref_mol.GetAtoms()):
            return dict(base, status="FAIL_CONNECTIVITY", connectivity_match=False, stereo_match=None, reference_canonical_smiles=ref["canonical_smiles"], predicted_canonical_smiles=None, predicted_bond_count=len(bond_lengths), reference_bond_count=ref_mol.GetNumBonds(), notes=["元素组成不匹配"])
        matches = pred_graph.GetSubstructMatches(ref_graph, uniquify=False, maxMatches=128, useChirality=False)
        if not matches:
            return dict(base, status="FAIL_CONNECTIVITY", connectivity_match=False, stereo_match=None, reference_canonical_smiles=ref["canonical_smiles"], predicted_canonical_smiles=None, predicted_bond_count=len(bond_lengths), reference_bond_count=ref_mol.GetNumBonds(), notes=["按共价半径推断的预测配体连接图与参考分子不同构（不比较键级）"])
        # Rebuild using reference bond orders, then assign stereochemistry from the predicted 3D coordinates.
        mapping = matches[0]
        mol3d = Chem.Mol(ref_mol)
        for a in mol3d.GetAtoms():
            a.SetChiralTag(Chem.ChiralType.CHI_UNSPECIFIED)
        for b in mol3d.GetBonds():
            b.SetStereo(Chem.BondStereo.STEREONONE)
            b.SetBondDir(Chem.BondDir.NONE)
        mol3d.RemoveAllConformers()
        conf = Chem.Conformer(len(atoms))
        for ri, pi in enumerate(mapping):
            x, y, z = atoms[pi]["pos"]
            conf.SetAtomPosition(ri, (x, y, z))
        mol3d.AddConformer(conf, assignId=True)
        Chem.SanitizeMol(mol3d)
        Chem.AssignStereochemistryFrom3D(mol3d, confId=0, replaceExistingTags=True)
        Chem.AssignStereochemistry(mol3d, cleanIt=True, force=True)
        pred_smiles = Chem.MolToSmiles(mol3d, canonical=True, isomericSmiles=True)
        ref_smiles = ref["canonical_smiles"]
        stereo_match = pred_smiles == ref_smiles
        # FindPotentialStereo identifies unassigned tetrahedral centres and alkene geometry.
        potential = list(Chem.FindPotentialStereo(ref_mol, cleanIt=False, flagPossible=True))
        unspecified = []
        for el in potential:
            if el.specified == Chem.StereoSpecified.Unspecified:
                try:
                    unspecified.append(str(el.type))
                except Exception:
                    unspecified.append("UnspecifiedStereo")
        notes = ["预测配体键级借用参考分子的化学键；立体化学由预测 3D 坐标重新判定。"]
        if unspecified:
            status = "REVIEW_REFERENCE_STEREO_UNSPECIFIED"
            notes.append("参考 SMILES 有未指定立体化学（" + "、".join(sorted(set(unspecified))) + "）；不能证明预测立体化学正确。")
        elif stereo_match:
            status = "PASS"
        else:
            status = "FAIL_STEREO_MISMATCH"
            notes.append("连接关系匹配，但由 3D 坐标指定的立体化学与参考不同。")
        # Bond-length sanity is diagnostic only, not a quantum-chemical validation.
        if bond_lengths:
            lengths = [x[2] for x in bond_lengths]
            too_long = [x for x in bond_lengths if x[2] > 2.15]
        else:
            lengths, too_long = [], []
        return dict(base, status=status, connectivity_match=True, stereo_match=bool(stereo_match), reference_canonical_smiles=ref_smiles, predicted_canonical_smiles=pred_smiles, predicted_bond_count=len(bond_lengths), reference_bond_count=ref_mol.GetNumBonds(), predicted_bond_length_min=round(min(lengths), 3) if lengths else None, predicted_bond_length_max=round(max(lengths), 3) if lengths else None, unusual_long_bonds=len(too_long), reference_stereo_unspecified=sorted(set(unspecified)), notes=notes)
    except Exception as e:
        return {"sample_id": rec["sample_id"], "enzyme_id": rec["enzyme_id"], "substrate_id": rec["substrate_id"], "predictor": rec["predictor"], "status": "FAIL_STRUCTURE_OR_CHEMISTRY", "connectivity_match": False, "stereo_match": None, "notes": [str(e)[:500]]}


def substrate_qc(i, o, p, s):
    manifest = _read_json(i["manifest"], "manifest")
    refs = _reference_library(i["library"])
    records = []
    for rec in manifest.get("records", []):
        sub = rec["substrate_id"]
        if sub not in refs:
            records.append({"sample_id": rec["sample_id"], "enzyme_id": rec["enzyme_id"], "substrate_id": sub, "predictor": rec["predictor"], "status": "FAIL_NO_REFERENCE", "connectivity_match": False, "stereo_match": None, "notes": ["ligandLibrary 无此 substrate_id"]})
            continue
        try:
            sel = _resolve_selector(rec, refs[sub])
            raw = _extract_ligand(rec["structure_path"], sel)
            records.append(_ligand_qc_one(rec, refs[sub], raw, raw))
        except Exception as e:
            records.append({"sample_id": rec["sample_id"], "enzyme_id": rec["enzyme_id"], "substrate_id": sub, "predictor": rec["predictor"], "status": "FAIL_LIGAND_SELECTION_OR_PARSE", "connectivity_match": False, "stereo_match": None, "notes": [str(e)[:500]]})
    counts = dict(Counter(r["status"] for r in records))
    result = {"schema": "helixflow.ligand-qc/v1", "reference_count": len(refs), "references": refs, "summary": counts, "records": records, "method_note": "连通性匹配 = 元素组成一致且预测坐标推断的键图与参考 SMILES 同构；不直接验证键级。PASS 还要求参考立体化学已明确，且由预测坐标指定的异构 SMILES 与参考一致。"}
    _write(o, "chemistry", _json_text(result))
    lines = ["# 底物化学结构与配体身份检查", "", "| 状态 | 数量 |", "|---|---:|"]
    lines += [f"| {k} | {v} |" for k, v in sorted(counts.items())]
    lines += ["", "参考分子：", "", "| substrate_id | 名称 | 分子式 | 单一同位素无关分子量 | 正式电荷 | 重原子 | SMILES |", "|---|---|---|---:|---:|---:|---|"]
    for sid, r in refs.items():
        lines.append(f"| {sid} | {r['name']} | {r['formula']} | {r['molecular_weight']} | {r['formal_charge']} | {r['heavy_atoms']} | `{r['canonical_smiles']}` |")
    lines += ["", result["method_note"], "", "仅成功匹配并完整定义立体化学（PASS）的候选可进入几何与生物物理证据筛选；缺失结构或参考不能被当作通过。"]
    _write(o, "report", "\n".join(lines) + "\n")


def _flatten_numeric(obj, prefix="", depth=0):
    out = {}
    if depth > 10:
        return out
    if _num(obj):
        out[prefix] = float(obj)
    elif isinstance(obj, dict):
        for k, v in obj.items():
            if not isinstance(k, str) or len(k) > 160:
                continue
            key = prefix + "." + k if prefix else k
            out.update(_flatten_numeric(v, key, depth + 1))
    elif isinstance(obj, list) and len(obj) <= 16 and all(_num(v) for v in obj):
        for idx, v in enumerate(obj):
            out[f"{prefix}[{idx}]"] = float(v)
    return out


def _canonical_metrics(flat, preferred):
    canonical = {}
    for key, val in flat.items():
        norm = re.sub(r"[^a-z0-9]", "", key.split(".")[-1].lower())
        canon = NORMALIZED_ALIAS.get(norm)
        if canon and canon not in canonical:
            canonical[canon] = val
    primary = next((k for k in preferred if k in canonical), None)
    return canonical, primary


def extract_confidence(path, preferred):
    flat, arrays = {}, {}
    suffix = Path(path).suffix.lower()
    if suffix == ".json":
        obj = _read_json(path, "置信度文件")
        flat = _flatten_numeric(obj)
        status = "OK" if flat else "NO_NUMERIC_METRICS"
    elif suffix == ".npz":
        import numpy as np
        with np.load(path, allow_pickle=False) as z:
            for k in z.files:
                arr = z[k]
                if arr.dtype.kind not in "fiu" or arr.size == 0:
                    continue
                if arr.size == 1:
                    val = float(arr.reshape(-1)[0])
                    if math.isfinite(val):
                        flat[k] = val
                elif arr.size > 20_000_000:
                    arrays[k] = {"shape": list(arr.shape), "skipped": "超过 20M 个元素，未展开"}
                else:
                    finite = arr[np.isfinite(arr)].astype(float)
                    if finite.size:
                        arrays[k] = {"shape": list(arr.shape), "count": int(finite.size), "min": float(finite.min()), "max": float(finite.max()), "mean": float(finite.mean())}
        status = "OK" if flat or arrays else "NO_NUMERIC_METRICS"
    else:
        raise ValueError("只支持 JSON 或 NPZ 置信度文件")
    canonical, primary = _canonical_metrics(flat, preferred)
    return {"status": status, "metrics": flat, "canonical": canonical, "array_summaries": arrays, "primary_metric": primary, "primary_score": canonical.get(primary) if primary else None}


def confidence_qc(i, o, p, s):
    manifest = _read_json(i["manifest"], "manifest")
    preferred = [x.strip() for x in p.get("preferredKeys", "").split(",") if x.strip()]
    records = []
    for rec in manifest.get("records", []):
        base = {k: rec[k] for k in ("sample_id", "enzyme_id", "substrate_id", "predictor")}
        cp = rec.get("confidence_path", "")
        if not cp:
            records.append(dict(base, status="MISSING_CONFIDENCE_PATH", source=None, note="清单未给出 confidence_path；不猜文件名、不补零"))
            continue
        try:
            val = extract_confidence(cp, preferred)
            records.append(dict(base, source=cp, **val))
        except Exception as e:
            records.append(dict(base, status="PARSE_ERROR", source=cp, error=str(e)[:500]))
    counts = dict(Counter(r["status"] for r in records))
    result = {"schema": "helixflow.confidence-report/v1", "summary": counts, "preferred_keys": preferred, "records": records, "method_note": "原样抽取各预测器置信度指标；原生分数的尺度可能不同，仅在同一预测器内部排序，不直接横比原始分数。数组只保留摘要，不伪造构象层面的数值。"}
    _write(o, "confidence", _json_text(result))
    lines = ["# 预测置信度抽取", "", result["method_note"], "", "| 状态 | 数量 |", "|---|---:|"] + [f"| {k} | {v} |" for k, v in sorted(counts.items())]
    lines += ["", "| sample_id | predictor | 状态 | 主指标 | 分数 | 原生指标数 |", "|---|---|---|---|---:|---:|"]
    for r in records:
        lines.append(f"| {r['sample_id']} | {r['predictor']} | {r['status']} | {r.get('primary_metric') or '-'} | {r.get('primary_score') if r.get('primary_score') is not None else '-'} | {len(r.get('metrics', {}))} |")
    _write(o, "report", "\n".join(lines) + "\n")


def _parse_sites(path):
    cfg = _read_json(path, "geometrySites")
    if cfg.get("schema") != "helixflow.geometry-sites/v1":
        raise ValueError("geometrySites 须包含 schema=helixflow.geometry-sites/v1")
    enzymes = cfg.get("enzymes")
    if not isinstance(enzymes, dict) or not enzymes:
        raise ValueError("geometrySites.enzymes 须为非空对象")
    for eid, rule in enzymes.items():
        _check_id("enzyme_id", eid)
        if not isinstance(rule, dict):
            raise ValueError(eid + " 规则须为对象")
        for kind in ("distances", "angles", "dihedrals"):
            entries = rule.get(kind, [])
            if not isinstance(entries, list):
                raise ValueError(f"{eid}.{kind} 须为数组")
            for item in entries:
                if not isinstance(item, dict) or not item.get("id"):
                    raise ValueError(f"{eid}.{kind} 条目须含 id")
                bounds = []
                for b in ("min", "max", "ideal"):
                    if b in item and item[b] is not None:
                        if not _num(item[b]):
                            raise ValueError(f"{eid}.{item['id']}.{b} 须为有限数值")
                        bounds.append(float(item[b]))
                if "min" in item and "max" in item and item["min"] is not None and item["max"] is not None and item["min"] > item["max"]:
                    raise ValueError(f"{eid}.{item['id']} min > max")
                if item.get("ideal") is not None:
                    ideal = float(item["ideal"])
                    if (item.get("min") is not None and ideal < float(item["min"])) or (item.get("max") is not None and ideal > float(item["max"])):
                        raise ValueError(f"{eid}.{item['id']} ideal 须位于给定 min/max 内")
                # Accept any configured range, not only physically plausible values.
    return cfg


def _atom_position(st, spec):
    if "ligand_atom" in spec:
        return None, "ligand_atom", spec["ligand_atom"]
    if "protein" not in spec or not isinstance(spec["protein"], dict):
        raise ValueError("几何原子须为 ligand_atom 或 {protein:{chain,resname,resseq,atom}}")
    p = spec["protein"]
    if not p.get("resname") or "resseq" not in p or not p.get("atom"):
        raise ValueError("蛋白原子需 resname, resseq, atom")
    chain_req = p.get("chain", "")
    icode = p.get("icode", "")
    matches = []
    for chain in st[0]:
        if chain_req and chain.name != chain_req:
            continue
        for res in chain:
            if res.name.upper() != str(p["resname"]).upper() or res.seqid.num != int(p["resseq"]) or (icode and _icode(res) != icode):
                continue
            for atom in res:
                if atom.name == p["atom"]:
                    matches.append(atom)
    if not matches:
        raise KeyError(f"未找到原子 {chain_req or '*'}:{p['resname']}:{p['resseq']}:{p['atom']}")
    chosen = next((a for a in matches if (a.altloc or "") in ("", "\0", " ", ".", "?")), matches[0])
    return [float(chosen.pos.x), float(chosen.pos.y), float(chosen.pos.z)], "protein", chosen.name


def _check_bound(value, item):
    lo, hi = item.get("min"), item.get("max")
    has_lo, has_hi = lo is not None, hi is not None
    if not has_lo and not has_hi:
        return "MEASURED_NO_THRESHOLD"
    if (has_lo and value < float(lo)) or (has_hi and value > float(hi)):
        return "FAIL"
    return "PASS"


def _measurement(kind, item, st, ligand_atoms):
    specs = {"distance": [], "angle": [], "dihedral": []}
    if kind == "distances":
        if not item.get("ligand_atom") or not item.get("protein"):
            raise ValueError("distance 需 ligand_atom 与 protein 原子")
        specs["distance"] = [{"ligand_atom": item.get("ligand_atom")}, {"protein": item.get("protein")}]
    else:
        specs["angle" if kind == "angles" else "dihedral"] = item.get("atoms", [])
        n = 3 if kind == "angles" else 4
        if not isinstance(item.get("atoms"), list) or len(item["atoms"]) != n:
            raise ValueError(f"{kind} 条目 atoms 须含 {n} 个原子选择器")
    points = []
    for kind_name, arr in specs.items():
        for spec in arr:
            if isinstance(spec, dict) and "ligand_atom" in spec:
                name = spec["ligand_atom"]
                found = [a for a in ligand_atoms if a["name"] == name]
                if not found:
                    raise KeyError("配体中未找到原子 " + str(name))
                points.append(found[0]["pos"])
            else:
                pos, _, _ = _atom_position(st, spec)
                points.append(pos)
    if kind == "distances":
        value = math.dist(points[0], points[1])
    elif kind == "angles":
        a, b, c = points
        v1 = [x - y for x, y in zip(a, b)]
        v2 = [x - y for x, y in zip(c, b)]
        n1, n2 = math.sqrt(sum(x * x for x in v1)), math.sqrt(sum(x * x for x in v2))
        if n1 < 1e-8 or n2 < 1e-8:
            raise ValueError("角度计算中出现重合原子")
        value = math.degrees(math.acos(max(-1.0, min(1.0, sum(x * y for x, y in zip(v1, v2)) / (n1 * n2)))))
    else:
        p0, p1, p2, p3 = points
        b0 = [p0[i] - p1[i] for i in range(3)]
        b1 = [p2[i] - p1[i] for i in range(3)]
        b2 = [p3[i] - p2[i] for i in range(3)]
        n1 = math.sqrt(sum(x * x for x in b1))
        if n1 < 1e-8:
            raise ValueError("二面角计算中出现重合原子")
        b1u = [x / n1 for x in b1]
        v = [b0[i] - sum(b0[j] * b1u[j] for j in range(3)) * b1u[i] for i in range(3)]
        w = [b2[i] - sum(b2[j] * b1u[j] for j in range(3)) * b1u[i] for i in range(3)]
        cross = [b1u[1] * v[2] - b1u[2] * v[1], b1u[2] * v[0] - b1u[0] * v[2], b1u[0] * v[1] - b1u[1] * v[0]]
        value = math.degrees(math.atan2(sum(cross[i] * w[i] for i in range(3)), sum(v[i] * w[i] for i in range(3))))
    return float(value)


def geometry_qc(i, o, p, s):
    manifest = _read_json(i["manifest"], "manifest")
    chem = _read_json(i["chemistry"], "chemistry")
    sites = _parse_sites(i["sites"])
    cmap = {r["sample_id"]: r for r in chem.get("records", [])}
    records = []
    for rec in manifest.get("records", []):
        base = {k: rec[k] for k in ("sample_id", "enzyme_id", "substrate_id", "predictor")}
        cr = cmap.get(rec["sample_id"])
        if not cr or cr.get("status") != "PASS" or not cr.get("ligand"):
            status = "SKIPPED_CHEMISTRY" if cr and cr.get("status") != "PASS" else "NO_RESOLVED_LIGAND"
            note = "底物化学或立体化学未通过检查，不把该配体的几何测量当作目标底物证据" if status == "SKIPPED_CHEMISTRY" else "底物检查阶段未解析目标配体，不能测量反应几何"
            records.append(dict(base, status=status, measurements=[], note=note))
            continue
        rule = sites["enzymes"].get(rec["enzyme_id"])
        if not rule or not any(rule.get(k) for k in ("distances", "angles", "dihedrals")):
            records.append(dict(base, status="MISSING_ENZYME_RULE", measurements=[], note="geometrySites 未为此 enzyme_id 定义测量；不套用其他同家族酶的几何阈值"))
            continue
        try:
            st = _read_structure(rec["structure_path"])
            lig = _extract_ligand(rec["structure_path"], {"chain": cr["ligand"]["chain"], "resname": cr["ligand"]["resname"], "resseq": cr["ligand"]["resseq"], "icode": cr["ligand"].get("icode", "")})
        except Exception as e:
            records.append(dict(base, status="STRUCTURE_ERROR", measurements=[], note=str(e)[:500]))
            continue
        mout, missing, failed = [], False, False
        for kind in ("distances", "angles", "dihedrals"):
            for item in rule.get(kind, []):
                unit = "angstrom" if kind == "distances" else "degree"
                try:
                    value = _measurement(kind, item, st, lig["atoms"])
                    stv = _check_bound(value, item)
                    if stv == "FAIL":
                        failed = True
                    elif stv == "MEASURED_NO_THRESHOLD":
                        missing = True
                    mo = {"id": item["id"], "type": kind[:-1] if kind != "distances" else "distance", "value": round(value, 6), "unit": unit, "min": item.get("min"), "max": item.get("max"), "ideal": item.get("ideal"), "status": stv}
                except Exception as e:
                    missing = True
                    mo = {"id": item["id"], "type": kind[:-1] if kind != "distances" else "distance", "value": None, "unit": unit, "min": item.get("min"), "max": item.get("max"), "ideal": item.get("ideal"), "status": "INCOMPLETE", "error": str(e)[:250]}
                mout.append(mo)
        if failed:
            status = "FAIL_GEOMETRY"
        elif missing:
            status = "REVIEW_INCOMPLETE_OR_NO_THRESHOLD"
        else:
            status = "PASS"
        records.append(dict(base, status=status, measurements=mout, ligand=cr["ligand"], thresholds_sha256=hashlib.sha256(json.dumps(rule, sort_keys=True, ensure_ascii=False).encode()).hexdigest()))
    counts = dict(Counter(r["status"] for r in records))
    result = {"schema": "helixflow.geometry-report/v1", "summary": counts, "records": records, "method_note": "仅计算用户为每种酶显式配置的距离、角度和二面角；仅按用户给定阈值判 PASS/FAIL，不内置 GH78/GH106 反应机制或通用几何阈值。"}
    _write(o, "geometry", _json_text(result))
    lines = ["# 催化相关几何评价", "", result["method_note"], "", "| 状态 | 数量 |", "|---|---:|"] + [f"| {k} | {v} |" for k, v in sorted(counts.items())]
    lines += ["", "| sample_id | 酶 | 预测器 | 状态 | 测量摘要 |", "|---|---|---|---|---|"]
    for r in records:
        m = "；".join(f"{x['id']}={x.get('value')} {x.get('unit', '')} [{x['status']}]" for x in r.get("measurements", [])) or r.get("note", "-")
        lines.append(f"| {r['sample_id']} | {r['enzyme_id']} | {r['predictor']} | {r['status']} | {m.replace('|', '/')} |")
    lines += ["", "几何阈值可能因酶的 retaining/inverting 机制、底物结合模式与构象而变化，须由研究者确认；距离命中不等同于催化反应发生。"]
    _write(o, "report", "\n".join(lines) + "\n")


def _clean_complex_pdb(st, lig, out_pdb, gemmi):
    clean = st.clone()
    clean.remove_alternative_conformations()
    clean.remove_waters()
    model = clean[0]
    kept_protein = 0
    kept_lig = 0
    removed = 0
    for chain in model:
        for idx in range(len(chain) - 1, -1, -1):
            res = chain[idx]
            is_target = chain.name == lig.chain and res.name.upper() == lig.resname.upper() and res.seqid.num == lig.resseq and _icode(res) == lig.icode
            is_protein = res.name.upper() in AA
            if is_target:
                kept_lig += 1
            elif is_protein:
                kept_protein += 1
            else:
                del chain[idx]
                removed += 1
    if kept_protein == 0 or kept_lig != 1:
        raise ValueError(f"清理后的复合物蛋白残基数 {kept_protein}、目标配体数 {kept_lig}，不满足 PLIP 需要")
    try:
        clean.remove_empty_chains()
    except Exception:
        pass
    clean.write_pdb(str(out_pdb))
    return {"protein_residues": kept_protein, "ligand_residues": kept_lig, "removed_residues": removed}


def _parse_plip_xml(xml_path):
    import xml.etree.ElementTree as ET
    root = ET.parse(xml_path).getroot()
    sites = []
    for bs in root.findall(".//bindingsite"):
        ident = bs.find("identifiers")
        if ident is None:
            continue
        site = {"identifiers": {c.tag: (c.text or "").strip() for c in ident if len(c) == 0 and len(c.attrib) == 0}, "interactions": {}}
        inters = bs.find("interactions")
        if inters is None:
            sites.append(site)
            continue
        for group in inters:
            items = []
            for el in group:
                rec = {}
                for c in el:
                    if len(c):
                        rec[c.tag] = {x.tag: (x.text or "").strip() for x in c}
                    else:
                        rec[c.tag] = (c.text or "").strip() if not c.attrib else {"value": (c.text or "").strip(), "attrs": dict(c.attrib)}
                items.append(rec)
            if items:
                site["interactions"][group.tag] = items
        sites.append(site)
    return sites


def _plip_identifiers(site):
    ids = site.get("identifiers", {})
    flattened = {}
    for k, v in ids.items():
        if isinstance(v, dict):
            flattened.update(v)
        else:
            flattened[k] = v
    return flattened


# Some pip Open Babel wheels omit the InChI output plugin that upstream PLIP
# calls solely to record a ligand identifier.  Compute only that identifier
# with RDKit when the native writer is unavailable; PLIP still performs all
# protonation and interaction detection using Open Babel and its own rules.
_PLIP_COMPAT = r'''
import os
from openbabel import pybel
_hf_original_write = pybel.Molecule.write
def _hf_write(self, format="smi", filename=None, overwrite=False, opt=None):
    if str(format).lower() == "inchikey":
        try:
            return _hf_original_write(self, format, filename, overwrite, opt)
        except ValueError:
            from rdkit import Chem
            from rdkit.Chem import inchi
            mol = Chem.MolFromSmiles(_hf_original_write(self, "can").split(None, 1)[0])
            key = inchi.MolToInchiKey(mol) if mol is not None else ""
            if not key:
                raise ValueError("无法由 RDKit 生成配体 InChIKey 标识")
            if filename:
                if not overwrite and os.path.isfile(filename):
                    raise OSError(filename + " already exists")
                with open(filename, "w", encoding="utf-8") as handle:
                    handle.write(key)
            return key
    return _hf_original_write(self, format, filename, overwrite, opt)
pybel.Molecule.write = _hf_write
'''


def _run_logged(cmd, cwd, log_path, timeout):
    """Run a non-interactive helper with bounded output and terminate its tree on timeout."""
    stop = {"creationflags": subprocess.CREATE_NO_WINDOW} if os.name == "nt" else {"start_new_session": True}
    with Path(log_path).open("wb") as log:
        proc = subprocess.Popen(cmd, cwd=str(cwd), stdin=subprocess.DEVNULL, stdout=log,
                                stderr=subprocess.STDOUT, **stop)
        try:
            return proc.wait(timeout=timeout)
        except subprocess.TimeoutExpired:
            if os.name == "nt":
                subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=10)
            else:
                import signal
                try:
                    os.killpg(proc.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
            try:
                proc.wait(timeout=5)
            except subprocess.TimeoutExpired:
                proc.kill()
            raise


def plip_qc(i, o, p, s):
    manifest = _read_json(i["manifest"], "manifest")
    chem = _read_json(i["chemistry"], "chemistry")
    cmap = {r["sample_id"]: r for r in chem.get("records", [])}
    timeout = int(p.get("timeoutSec", 120))
    records = []
    for rec in manifest.get("records", []):
        base = {k: rec[k] for k in ("sample_id", "enzyme_id", "substrate_id", "predictor")}
        cr = cmap.get(rec["sample_id"])
        if not cr or cr.get("status") != "PASS" or not cr.get("ligand"):
            records.append(dict(base, status="SKIPPED_CHEMISTRY", interactions=[], note="底物化学/配体身份非 PASS，不把该配体的 PLIP 接触当作目标底物证据"))
            continue
        try:
            import gemmi
            import rdkit  # noqa: F401  # environment guard; PLIP itself does not need RDKit
            temp_root = Path(o["interactions"]).parent / "plip_work"
            temp_root.mkdir(exist_ok=True)
            # Use a digest, not the raw identifier: IDs such as "." or ".."
            # must never address the work root or its parent.
            safe = hashlib.sha256(rec["sample_id"].encode("utf-8")).hexdigest()[:24]
            work = temp_root / safe
            if work.exists():
                shutil.rmtree(work)
            work.mkdir()
            st = _read_structure(rec["structure_path"])
            sel = {"chain": cr["ligand"]["chain"], "resname": cr["ligand"]["resname"], "resseq": cr["ligand"]["resseq"], "icode": cr["ligand"].get("icode", "")}
            # Re-read the unmodified structure so cloning does not depend on chemistry atoms.
            class Lig:
                pass
            lig = Lig()
            lig.chain, lig.resname, lig.resseq, lig.icode = sel["chain"], sel["resname"], sel["resseq"], sel["icode"]
            pdb = work / "complex.pdb"
            cleaning = _clean_complex_pdb(st, lig, pdb, gemmi)
            outdir = work / "report"
            outdir.mkdir()
            cmd = [sys.executable, "-c", _PLIP_COMPAT + "\nfrom plip.plipcmd import main\nmain()\n", "-f", str(pdb), "-o", str(outdir), "-x", "--name", "interactions", "--maxthreads", "1"]
            if p.get("protonation", "add") == "as_is":
                cmd.append("--nohydro")
            # PLIP writes result files into outdir; keep its stdout/stderr as evidence.
            # Use a file rather than a Python reader thread on stdout: the latter can
            # linger when the Windows venv launcher's child inherits the pipe.  Waiting
            # on the process itself also returns as soon as the analysis has finished.
            log_path = work / "plip.log"
            try:
                returncode = _run_logged(cmd, work, log_path, timeout)
            except subprocess.TimeoutExpired as exc:
                tail = log_path.read_text(encoding="utf-8", errors="replace")[-600:]
                raise RuntimeError("PLIP 超时 " + str(timeout) + " 秒: " + tail) from exc
            output = log_path.read_text(encoding="utf-8", errors="replace")
            xmls = list(outdir.rglob("*.xml"))
            if returncode != 0 or not xmls:
                raise RuntimeError("PLIP 退出码 " + str(returncode) + ": " + output[-600:])
            sites = _parse_plip_xml(xmls[0])
            # Only retain the requested ligand binding site if PLIP reports identifiers.
            chosen = []
            for site in sites:
                ids = _plip_identifiers(site)
                lig_id = str(ids.get("ligand", ids.get("ligandname", ids.get("hetid", "")))).upper()
                if not lig_id or lig_id == sel["resname"].upper():
                    chosen.append(site)
            if not chosen:
                raise ValueError("PLIP XML binding site 不含目标配体 " + sel["resname"])
            interactions = chosen
            counts = Counter()
            for site in interactions:
                for group, items in site.get("interactions", {}).items():
                    counts[group] += len(items)
            if not interactions:
                raise ValueError("PLIP XML 无 binding site；不将其解释为零接触")
            records.append(dict(base, status="OK", interactions=interactions, interaction_counts=dict(counts), total_contacts=sum(counts.values()), protein_residues=cleaning["protein_residues"], ligand_selector=sel, protonation=p.get("protonation", "add"), report_xml=xmls[0].name))
        except Exception as e:
            records.append(dict(base, status="PLIP_FAILED", interactions=[], note=str(e)[:800]))
    counts = dict(Counter(r["status"] for r in records))
    result = {"schema": "helixflow.plip-report/v1", "summary": counts, "records": records, "method_note": "PLIP 3.x 基于给定三维坐标的规则检测；非共价相互作用证据不等同于催化活性。预测结构通常需补氢，质子化/电荷状态会影响结果，须结合催化机制复核。"}
    _write(o, "interactions", _json_text(result))
    lines = ["# PLIP 蛋白–配体相互作用", "", result["method_note"], "", "| 状态 | 数量 |", "|---|---:|"] + [f"| {k} | {v} |" for k, v in sorted(counts.items())]
    lines += ["", "| sample_id | 预测器 | 状态 | 总接触 | 类型计数 | 说明 |", "|---|---|---|---:|---|---|"]
    for r in records:
        counts_txt = "; ".join(f"{k}:{v}" for k, v in sorted(r.get("interaction_counts", {}).items())) or "-"
        lines.append(f"| {r['sample_id']} | {r['predictor']} | {r['status']} | {r.get('total_contacts', 0)} | {counts_txt} | {(r.get('note') or '-').replace('|', '/')} |")
    lines += ["", "原始接触类型与原子对保存在结构化 interactions JSON；同类型接触数可重叠，不应当作独立的能量项。"]
    _write(o, "report", "\n".join(lines) + "\n")


def _geometry_fitness(geom):
    vals = []
    for m in geom.get("measurements", []):
        if m.get("status") != "PASS" or m.get("value") is None:
            continue
        ideal = m.get("ideal")
        if ideal is None:
            vals.append(1.0)
            continue
        lo, hi = m.get("min"), m.get("max")
        scales = []
        if lo is not None:
            scales.append(abs(float(ideal) - float(lo)))
        if hi is not None:
            scales.append(abs(float(hi) - float(ideal)))
        scale = max(scales) if scales else 0.0
        if scale <= 0:
            vals.append(1.0 if abs(m["value"] - float(ideal)) <= 1e-9 else 0.0)
        else:
            vals.append(max(0.0, 1.0 - abs(m["value"] - float(ideal)) / scale))
    return sum(vals) / len(vals) if vals else None


def select_complexes(i, o, p, s):
    manifest = _read_json(i["manifest"], "manifest")
    reports = {
        "chemistry": _read_json(i["chemistry"], "chemistry"),
        "confidence": _read_json(i["confidence"], "confidence"),
        "geometry": _read_json(i["geometry"], "geometry"),
        "plip": _read_json(i["interactions"], "interactions"),
    }
    maps = {k: {r["sample_id"]: r for r in v.get("records", [])} for k, v in reports.items()}
    eligible = []
    ranking = []
    for rec in manifest["records"]:
        sid = rec["sample_id"]
        cr, fr, gr, pr = (maps[k].get(sid, {}) for k in ("chemistry", "confidence", "geometry", "plip"))
        reasons = []
        if cr.get("status") != "PASS":
            reasons.append("CHEMISTRY:" + str(cr.get("status", "MISSING")))
        if fr.get("status") != "OK" or not _num(fr.get("primary_score")):
            reasons.append("CONFIDENCE:" + str(fr.get("status", "MISSING")))
        if gr.get("status") != "PASS":
            reasons.append("GEOMETRY:" + str(gr.get("status", "MISSING")))
        if pr.get("status") != "OK":
            reasons.append("PLIP:" + str(pr.get("status", "MISSING")))
        row = {k: rec[k] for k in ("sample_id", "enzyme_id", "substrate_id", "predictor")}
        row.update(gate="ELIGIBLE" if not reasons else "EXCLUDED", reason=";".join(reasons), primary_metric=fr.get("primary_metric"), primary_score=fr.get("primary_score"), geometry_fitness=_geometry_fitness(gr) if gr.get("status") == "PASS" else None, plip_total_contacts=pr.get("total_contacts") if pr.get("status") == "OK" else None, plip_interaction_types=len([k for k, v in pr.get("interaction_counts", {}).items() if v]) if pr.get("status") == "OK" else None, within_predictor_rank=None, within_predictor_percentile=None)
        if not reasons:
            eligible.append((rec, cr, fr, gr, pr, row))
        ranking.append(row)
    # Confidence ranks are valid only inside one predictor (and one enzyme–substrate pair).
    for (pair, pred) in sorted({((r[0]["enzyme_id"], r[0]["substrate_id"]), r[0]["predictor"]) for r in eligible}):
        group = [t for t in eligible if (t[0]["enzyme_id"], t[0]["substrate_id"], t[0]["predictor"]) == (pair[0], pair[1], pred)]
        group.sort(key=lambda t: (-float(t[2]["primary_score"]), t[0]["sample_id"]))
        best_score = float(group[0][2]["primary_score"])
        scores = [float(t[2]["primary_score"]) for t in group]
        for t in group:
            score = float(t[2]["primary_score"])
            rank = 1 + sum(1 for value in scores if value > score)
            t[5]["within_predictor_rank"] = rank
            t[5]["within_predictor_n"] = len(group)
            t[5]["within_predictor_percentile"] = 1.0 - (rank - 1) / len(group)
            t[5]["predictor_top_tie"] = score == best_score
    selected_rows, alerts = [], []
    by_pair = defaultdict(list)
    for t in eligible:
        by_pair[(t[0]["enzyme_id"], t[0]["substrate_id"])].append(t)
    for pair, group in sorted(by_pair.items()):
        preds = defaultdict(list)
        for t in group:
            preds[t[0]["predictor"]].append(t)
        finalists = []
        for pred in sorted(preds):
            block = sorted(preds[pred], key=lambda t: (-float(t[2]["primary_score"]), t[0]["sample_id"]))
            top = float(block[0][2]["primary_score"])
            finalists.extend([t for t in block if float(t[2]["primary_score"]) == top])
        for t in finalists:
            t[5]["finalist"] = True
        # Geometry fit first; then PLIP interaction-type breadth, then confidence percentile within predictor; predictor name last.
        def key(t):
            row = t[5]
            return (-(row["geometry_fitness"] if row["geometry_fitness"] is not None else -1.0), -(row["plip_interaction_types"] or 0), -(row["within_predictor_percentile"] or 0.0), t[0]["predictor"], t[0]["sample_id"])
        ordered = sorted(finalists, key=key)
        winner = ordered[0]
        winner[5]["finalist"] = True
        winner[5]["decision"] = "PROVISIONAL_SELECTED"
        if len(ordered) > 1 and key(ordered[0])[:-2] == key(ordered[1])[:-2]:
            alerts.append(f"{pair[0]} / {pair[1]}：证据指标完全并列，按预测器名称字典序打破平局；应人工复核。")
        for t in group:
            if t is winner:
                continue
            t[5]["decision"] = "FINALIST_NOT_SELECTED" if t[5].get("finalist") else "ELIGIBLE_NOT_SELECTED"
        row = dict(winner[5])
        row.update(pair_eligible=len(group), pair_finalists=len(finalists), pair_samples=sum(1 for r in manifest["records"] if (r["enzyme_id"], r["substrate_id"]) == pair), tie_break_warning=any(a.startswith(f"{pair[0]} / {pair[1]}：") for a in alerts))
        selected_rows.append(row)
    # Pairs without an eligible candidate must remain explicit.
    all_pairs = sorted({(r["enzyme_id"], r["substrate_id"]) for r in manifest["records"]})
    unresolved = []
    for pair in all_pairs:
        if pair not in by_pair:
            reasons = Counter()
            for r in ranking:
                if (r["enzyme_id"], r["substrate_id"]) == pair:
                    reasons[r["reason"]] += 1
            unresolved.append(f"{pair[0]} / {pair[1]}：无合格候选；排除原因：{dict(reasons)}")
    cols = ["sample_id", "enzyme_id", "substrate_id", "predictor", "gate", "reason", "finalist", "decision", "within_predictor_rank", "within_predictor_n", "within_predictor_percentile", "primary_metric", "primary_score", "geometry_fitness", "plip_total_contacts", "plip_interaction_types"]
    sel_cols = ["enzyme_id", "substrate_id", "sample_id", "predictor", "decision", "primary_metric", "primary_score", "geometry_fitness", "plip_total_contacts", "plip_interaction_types", "within_predictor_rank", "within_predictor_n", "within_predictor_percentile", "pair_eligible", "pair_finalists", "pair_samples", "tie_break_warning"]
    def table(rows, columns):
        out = ["\t".join(columns)]
        for r in rows:
            vals = []
            for c in columns:
                v = r.get(c)
                if v is None:
                    vals.append("NA")
                elif isinstance(v, bool):
                    vals.append("true" if v else "false")
                else:
                    vals.append(str(v).replace("\t", " ").replace("\n", " "))
            out.append("\t".join(vals))
        return "\n".join(out) + "\n"
    _write(o, "selected", table(selected_rows, sel_cols))
    _write(o, "ranking", table(ranking, cols))
    lines = ["# 酶–底物复合物结构优选（暂定推荐）", "", f"清单 {len(manifest['records'])} 个结构 · 酶–底物对 {len(all_pairs)} · 合格候选 {len(eligible)} · 输出推荐 {len(selected_rows)}", "", "## 判定规则", "", "- 硬门槛：底物化学/立体化学 PASS；置信度可抽取；全部配置几何阈值 PASS；PLIP 成功。任一项缺失或失败均不进入最终候选。", "- 候选提名：仅在**同一酶–底物对、同一预测器**内按该预测器原生主置信度取最高分；不同预测器的原生分数不直接比较。", "- 跨预测器暂定排序：几何贴近度（有 ideal 时按距 ideal 的归一化 closeness；无 ideal 的合格几何记 1）→ PLIP 有相互作用的类别数 → 同预测器内置信度排名百分位 → 预测器名称字典序。最后一项仅是确定性打破平局，不是科学优先级。", "- 这是可复核的优先级建议，不是实验亲和力或催化活性的证明；PLIP 接触数非能量评分，几何阈值须按酶机制确认。", "", "## 每对暂定推荐", "", "| 酶 | 底物 | 结构 | 预测器 | 主置信度 | 置信度排名 | 几何贴近度 | PLIP 接触 | 合格/提名/总数 | 并列提醒 |", "|---|---|---|---|---|---:|---:|---:|---|---|"]
    for r in selected_rows:
        fmt = lambda x: f"{x:.4f}" if isinstance(x, float) else str(x if x is not None else "NA")
        lines.append(f"| {r['enzyme_id']} | {r['substrate_id']} | {r['sample_id']} | {r['predictor']} | {r['primary_metric']}={fmt(r['primary_score'])} | {r['within_predictor_rank']} | {fmt(r['geometry_fitness'])} | {fmt(r['plip_total_contacts'])} | {r['pair_eligible']}/{r['pair_finalists']}/{r['pair_samples']} | {'是' if r['tie_break_warning'] else '否'} |")
    if unresolved:
        lines += ["", "## 未产生推荐的酶–底物对", ""] + ["- " + x for x in unresolved]
    if alerts:
        lines += ["", "## 并列 / 人工复核提醒", ""] + ["- " + x for x in alerts]
    excluded = Counter()
    for r in ranking:
        if r["gate"] != "ELIGIBLE":
            for part in r["reason"].split(";"):
                excluded[part.split(":")[0]] += 1
    lines += ["", "## 证据边界", "", "全部候选的硬过滤原因、各预测器提名和均分保留在 ranking TSV；结构化证据见各上游节点 JSON。推荐不替代研究者对配体化学、催化残基角色、反应坐标阈值、质子化状态和结合模式的逐项确认。", "", "排除的门类（一个候选可有多类原因）：" + "；".join(f"{k}={v}" for k, v in sorted(excluded.items()))]
    _write(o, "report", "\n".join(lines) + "\n")


OPS = {
    "complexIntake": intake,
    "substrateQC": substrate_qc,
    "confidenceQC": confidence_qc,
    "geometryQC": geometry_qc,
    "plipQC": plip_qc,
    "selectComplex": select_complexes,
}
