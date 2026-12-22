"""Synthetic-only regression tests for the complex-evidence workflow.

RDKit generates one alpha-D-glucose 3D fixture. No downloaded data, model
weights, or real predictions are needed. PLIP is stubbed only in the unit
tests; its real subprocess contract is covered by the local smoke run.
"""
import csv
import importlib
import importlib.util
import json
import math
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

ALPHA = "OC[C@H]1O[C@H](O)[C@@H](O)[C@H](O)[C@H]1O"
BETA = "OC[C@H]1O[C@@H](O)[C@@H](O)[C@H](O)[C@H]1O"
UNSPECIFIED = "OCC1OC(O)C(O)C(O)C1O"
MANIFEST_COLS = ["sample_id", "enzyme_id", "substrate_id", "predictor", "structure_path", "confidence_path"]


def _write_tsv(path, columns, rows):
    with Path(path).open("w", encoding="utf-8", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=columns, delimiter="\t", lineterminator="\n")
        writer.writeheader()
        writer.writerows(rows)
    return str(path)


def _write_pdb(path, ligand, protein):
    import gemmi

    structure = gemmi.Structure()
    structure.add_model(gemmi.Model("1"))
    chain = gemmi.Chain("A")
    for resname, seq, het, atoms in (("ALA", 1, "A", protein), ("GLC", 301, "H", ligand)):
        if not atoms:
            continue
        residue = gemmi.Residue()
        residue.name = resname
        residue.seqid = gemmi.SeqId(seq, " ")
        residue.het_flag = het
        for name, element, xyz in atoms:
            atom = gemmi.Atom()
            atom.name = name
            atom.element = gemmi.Element(element)
            atom.pos = gemmi.Position(*xyz)
            atom.occ = 1.0
            atom.b_iso = 20.0
            residue.add_atom(atom)
        chain.add_residue(residue)
    # Populate the chain first; adding an empty chain to a model copies it.
    structure[0].add_chain(chain)
    structure.write_pdb(str(path))
    return str(path)


@unittest.skipUnless(all(importlib.util.find_spec(m) for m in ("rdkit", "gemmi", "numpy")), "需要 requirements-analysis.txt")
class ComplexEvidenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="helixflow-complex-tests-")
        cls.root = Path(cls.tmp.name)
        cls.cq = importlib.import_module("complex_qc")
        from rdkit import Chem, RDLogger
        from rdkit.Chem import AllChem
        RDLogger.DisableLog("rdApp.warning")
        mol = Chem.AddHs(Chem.MolFromSmiles(ALPHA))
        if AllChem.EmbedMolecule(mol, randomSeed=0xC0FFEE) != 0:
            raise RuntimeError("RDKit 无法生成测试用三维葡萄糖构象")
        conf = mol.GetConformer()
        heavy = []
        for atom in mol.GetAtoms():
            if atom.GetAtomicNum() <= 1:
                continue
            symbol = atom.GetSymbol()
            point = conf.GetAtomPosition(atom.GetIdx())
            heavy.append((f"{symbol}{atom.GetIdx() + 1}", symbol, (point.x, point.y, point.z)))
        cls.heavy = heavy
        cls.lig_pdb = _write_pdb(cls.root / "glucose.pdb", heavy, [])
        L = heavy[4][2]
        cls.ligand_atom = heavy[4][0]
        cls.L = L
        protein = [
            ("N", "N", (L[0], L[1], L[2] + 1.0)),
            ("CA", "C", (L[0] + 1.0, L[1], L[2] + 1.0)),
            ("C", "C", (L[0] + 1.0, L[1] + 2.0, L[2] + 1.0)),
            ("O", "O", (L[0] + 2.0, L[1] + 2.0, L[2] + 1.0)),
        ]
        cls.complex_pdb = _write_pdb(cls.root / "complex.pdb", heavy, protein)

    @classmethod
    def tearDownClass(cls):
        cls.tmp.cleanup()

    def setUp(self):
        self.case = Path(tempfile.mkdtemp(dir=self.root))

    def run_op(self, name, inputs, params=None, suffix=None):
        stem = suffix or name
        out = self.case / stem
        out.mkdir()
        outputs = {"manifest": out / "manifest.json", "report": out / "report.md", "chemistry": out / "chemistry.json", "confidence": out / "confidence.json", "geometry": out / "geometry.json", "interactions": out / "interactions.json", "selected": out / "selected.tsv", "ranking": out / "ranking.tsv", "summary": out / "summary.md"}
        self.cq.OPS[name]({k: str(v) for k, v in inputs.items()}, {k: str(v) for k, v in outputs.items()}, params or {}, {})
        return {k: str(v) for k, v in outputs.items()}

    def calls(self, spec, extra=None):
        rows = []
        for sample_id, enzyme, substrate, predictor, pdb, conf in spec:
            row = dict(sample_id=sample_id, enzyme_id=enzyme, substrate_id=substrate, predictor=predictor, structure_path=str(pdb), confidence_path=str(conf or ""))
            rows.append(row)
        return _write_tsv(self.case / "input.tsv", MANIFEST_COLS, rows)

    def library(self, extra=()):
        rows = [
            dict(substrate_id="ALPHA", name="alpha-D-glucose", smiles=ALPHA, ligand_resname="GLC", ligand_resseq="301"),
            dict(substrate_id="BETA", name="beta-D-glucose", smiles=BETA, ligand_resname="GLC", ligand_resseq="301"),
            dict(substrate_id="UNSPEC", name="unspecified anomer", smiles=UNSPECIFIED, ligand_resname="GLC", ligand_resseq="301"),
            dict(substrate_id="ETHANOL", name="ethanol", smiles="CCO", ligand_resname="GLC", ligand_resseq="301"),
            *extra,
        ]
        return _write_tsv(self.case / "library.tsv", ["substrate_id", "name", "smiles", "ligand_resname", "ligand_resseq"], rows)

    def sites(self, invalid=False):
        atom = self.ligand_atom
        n = {"protein": {"chain": "A", "resname": "ALA", "resseq": 1, "atom": "N"}}
        ca = {"protein": {"chain": "A", "resname": "ALA", "resseq": 1, "atom": "CA"}}
        c = {"protein": {"chain": "A", "resname": "ALA", "resseq": 1, "atom": "C"}}
        rule = {
            "distances": [{"id": "d", "ligand_atom": atom, **n, "ideal": 1.0, "min": 0.8, "max": 1.2}],
            "angles": [{"id": "a", "atoms": [{"ligand_atom": atom}, n, ca], "ideal": 90.0, "min": 80.0, "max": 100.0}],
            "dihedrals": [{"id": "t", "atoms": [{"ligand_atom": atom}, n, ca, c], "ideal": 90.0, "min": 80.0, "max": 100.0}],
        }
        if invalid:
            rule["distances"][0].update(min=1.05, max=1.5, ideal=1.1)
        path = self.case / "geometry-sites.json"
        path.write_text(json.dumps({"schema": "helixflow.geometry-sites/v1", "enzymes": {"E1": rule}}), encoding="utf-8")
        return str(path)

    def mock_plip(self, cmd, cwd, log_path, timeout):
        self.assertEqual(cmd[cmd.index("-x")], "-x")
        self.assertEqual(cmd[cmd.index("--name") + 1], "interactions")
        self.assertEqual(timeout, 120)
        outdir = Path(cmd[cmd.index("-o") + 1])
        self.assertTrue(outdir.is_dir())
        self.assertTrue((outdir.parent / "complex.pdb").is_file())
        self.assertEqual(Path(cwd), outdir.parent)
        Path(log_path).write_text("stub PLIP interaction search\n", encoding="utf-8")
        (outdir / "interactions.xml").write_text(
            '<report><interactionreport>'
            '<bindingsite id="1"><identifiers><hetid>GLC</hetid><chain>A</chain><position>301</position></identifiers>'
            '<interactions><hydrogen_bonds><hydrogen_bond><resnr>1</resnr><restype>ALA</restype><donoratom>N</donoratom><acceptoratom>O4</acceptoratom></hydrogen_bond></hydrogen_bonds>'
            '<hydrophobic_interactions><hydrophobic_interaction><resnr>2</resnr><restype>ALA</restype><ligcarbonidx>4</ligcarbonidx><protcarbonidx>CB</protcarbonidx></hydrophobic_interaction></hydrophobic_interactions></interactions></bindingsite>'
            '<bindingsite id="2"><identifiers><hetid>EDO</hetid><chain>A</chain><position>401</position></identifiers>'
            '<interactions><hydrogen_bonds><hydrogen_bond><resnr>3</resnr></hydrogen_bond><hydrogen_bond><resnr>4</resnr></hydrogen_bond></hydrogen_bonds></interactions></bindingsite>'
            '</interactionreport></report>',
            encoding="utf-8",
        )
        return 0

    def test_intake_validation_and_pair_counts(self):
        manifest = self.calls([("alpha1", "E1", "ALPHA", "P1", self.lig_pdb, None), ("alpha2", "E1", "ALPHA", "P1", self.lig_pdb, None), ("alpha3", "E1", "ALPHA", "P2", self.lig_pdb, None)])
        out = self.run_op("complexIntake", {"manifest": manifest})
        result = json.loads(Path(out["manifest"]).read_text(encoding="utf-8"))
        self.assertEqual(result["schema"], "helixflow.complex-manifest/v1")
        self.assertEqual(result["counts"]["samples"], 3)
        self.assertEqual(result["counts"]["pairs"], 1)
        self.assertEqual(result["records"][0]["structure_path"], str(Path(self.lig_pdb).resolve()))
        self.assertTrue(any("样本数不均衡" in warning for warning in result["warnings"]))
        self.assertIn("# 复合物预测清单", Path(out["summary"]).read_text(encoding="utf-8"))
        # Reject path-like or special identifiers before any filesystem path is built from them.
        for invalid in (".", "..", "a/b"):
            with self.assertRaisesRegex(ValueError, "须为字母"):
                self.cq._check_id("sample_id", invalid)
        # Header errors carry the column name.
        bad = self.case / "bad.tsv"
        bad.write_text("sample_id\tenzyme_id\tsubstrate_id\tpredictor\tstructure_path\textra\nx\tE1\tALPHA\tP1\t" + str(self.lig_pdb) + "\tz\n", encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "未知列 extra"):
            self.run_op("complexIntake", {"manifest": str(bad)}, suffix="unknown")

    def test_substrate_chemistry_and_error_classes(self):
        manifest = self.calls([(name.lower(), "E1", name, "P1", self.lig_pdb, None) for name in ("ALPHA", "BETA", "UNSPEC", "ETHANOL", "MISSING")])
        first = self.run_op("complexIntake", {"manifest": manifest})
        out = self.run_op("substrateQC", {"manifest": first["manifest"], "library": self.library()})
        result = json.loads(Path(out["chemistry"]).read_text(encoding="utf-8"))
        rows = {r["substrate_id"]: r for r in result["records"]}
        self.assertEqual(rows["ALPHA"]["status"], "PASS")
        self.assertTrue(rows["ALPHA"]["stereo_match"])
        self.assertEqual(rows["ALPHA"]["predicted_canonical_smiles"], rows["ALPHA"]["reference_canonical_smiles"])
        self.assertEqual(rows["BETA"]["status"], "FAIL_STEREO_MISMATCH")
        self.assertTrue(rows["BETA"]["connectivity_match"])
        self.assertFalse(rows["BETA"]["stereo_match"])
        self.assertEqual(rows["UNSPEC"]["status"], "REVIEW_REFERENCE_STEREO_UNSPECIFIED")
        self.assertEqual(rows["ETHANOL"]["status"], "FAIL_CONNECTIVITY")
        self.assertEqual(rows["MISSING"]["status"], "FAIL_NO_REFERENCE")
        self.assertEqual(result["summary"], {"PASS": 1, "FAIL_STEREO_MISMATCH": 1, "REVIEW_REFERENCE_STEREO_UNSPECIFIED": 1, "FAIL_CONNECTIVITY": 1, "FAIL_NO_REFERENCE": 1})
        self.assertIn("不直接验证键级", result["method_note"])

    def test_confidence_json_npz_missing_and_preferred_key(self):
        import numpy as np
        js = self.case / "conf.json"
        js.write_text(json.dumps({"ranking_score": 0.83, "iptm": 0.71, "nested": {"ligand_iptm": 0.62}, "labels": ["a"]}), encoding="utf-8")
        npz = self.case / "conf.npz"
        np.savez(npz, plddt=np.array([0.3, 0.8], dtype=np.float32), scalar=np.array(0.75, dtype=np.float32), ignored=np.array(["x"]))
        manifest = self.calls([("json1", "E1", "ALPHA", "P1", self.lig_pdb, js), ("npz1", "E1", "ALPHA", "P2", self.lig_pdb, npz), ("missing1", "E1", "ALPHA", "P3", self.lig_pdb, None)])
        first = self.run_op("complexIntake", {"manifest": manifest})
        out = self.run_op("confidenceQC", {"manifest": first["manifest"]}, {"preferredKeys": "ranking_score,aggregate_score,iptm"})
        result = json.loads(Path(out["confidence"]).read_text(encoding="utf-8"))
        rows = {r["sample_id"]: r for r in result["records"]}
        self.assertEqual(rows["json1"]["status"], "OK")
        self.assertEqual(rows["json1"]["primary_metric"], "ranking_score")
        self.assertAlmostEqual(rows["json1"]["primary_score"], 0.83)
        self.assertEqual(rows["json1"]["canonical"]["ligand_iptm"], 0.62)
        self.assertEqual(rows["npz1"]["status"], "OK")
        self.assertAlmostEqual(rows["npz1"]["metrics"]["scalar"], 0.75)
        self.assertEqual(rows["npz1"]["array_summaries"]["plddt"]["count"], 2)
        self.assertIsNone(rows["npz1"]["primary_score"])
        self.assertEqual(rows["missing1"]["status"], "MISSING_CONFIDENCE_PATH")

    def test_geometry_measurements_gating_and_thresholds(self):
        manifest = self.calls([("alpha1", "E1", "ALPHA", "P1", self.complex_pdb, None), ("alphaNoRule", "E2", "ALPHA", "P1", self.complex_pdb, None), ("beta1", "E1", "BETA", "P1", self.complex_pdb, None), ("alphaFail", "E1", "ALPHA", "P2", self.complex_pdb, None)])
        first = self.run_op("complexIntake", {"manifest": manifest})
        chem = self.run_op("substrateQC", {"manifest": first["manifest"], "library": self.library()})
        geom = self.run_op("geometryQC", {"manifest": first["manifest"], "chemistry": chem["chemistry"], "sites": self.sites()})
        result = json.loads(Path(geom["geometry"]).read_text(encoding="utf-8"))
        rows = {r["sample_id"]: r for r in result["records"]}
        self.assertEqual(rows["alpha1"]["status"], "PASS")
        values = {m["id"]: m for m in rows["alpha1"]["measurements"]}
        self.assertAlmostEqual(values["d"]["value"], 1.0, places=5)
        self.assertAlmostEqual(values["a"]["value"], 90.0, places=5)
        self.assertAlmostEqual(values["t"]["value"], 90.0, places=5)
        self.assertEqual({m["status"] for m in rows["alpha1"]["measurements"]}, {"PASS"})
        self.assertEqual(rows["alphaNoRule"]["status"], "MISSING_ENZYME_RULE")
        self.assertEqual(rows["beta1"]["status"], "SKIPPED_CHEMISTRY")
        self.assertEqual(rows["beta1"]["measurements"], [])
        self.assertAlmostEqual(self.cq._geometry_fitness(rows["alpha1"]), 1.0)
        # A second site file tightens one threshold to verify the measured value is classified, not coerced.
        failed_sites = self.sites(invalid=True)
        geom_fail = self.run_op("geometryQC", {"manifest": first["manifest"], "chemistry": chem["chemistry"], "sites": failed_sites}, suffix="geomfail")
        failed = {r["sample_id"]: r for r in json.loads(Path(geom_fail["geometry"]).read_text(encoding="utf-8"))["records"]}
        self.assertEqual(failed["alpha1"]["status"], "FAIL_GEOMETRY")
        self.assertEqual(failed["alpha1"]["measurements"][0]["status"], "FAIL")
        self.assertEqual(self.cq._check_bound(2.8, {"min": None, "max": None}), "MEASURED_NO_THRESHOLD")
        self.assertEqual(self.cq._check_bound(3.3, {"min": 2.5, "max": 3.2}), "FAIL")

    def test_plip_contract_target_site_only_and_chem_gate(self):
        manifest = self.calls([("alpha1", "E1", "ALPHA", "P1", self.complex_pdb, None), ("beta1", "E1", "BETA", "P1", self.complex_pdb, None)])
        first = self.run_op("complexIntake", {"manifest": manifest})
        chem = self.run_op("substrateQC", {"manifest": first["manifest"], "library": self.library()})
        with mock.patch.object(self.cq, "_run_logged", side_effect=self.mock_plip) as run:
            out = self.run_op("plipQC", {"manifest": first["manifest"], "chemistry": chem["chemistry"]})
        self.assertEqual(run.call_count, 1)
        result = json.loads(Path(out["interactions"]).read_text(encoding="utf-8"))
        rows = {r["sample_id"]: r for r in result["records"]}
        self.assertEqual(rows["beta1"]["status"], "SKIPPED_CHEMISTRY")
        self.assertEqual(rows["alpha1"]["status"], "OK")
        self.assertEqual(rows["alpha1"]["total_contacts"], 2)
        self.assertEqual(rows["alpha1"]["interaction_counts"], {"hydrogen_bonds": 1, "hydrophobic_interactions": 1})
        self.assertEqual([s["identifiers"]["hetid"] for s in rows["alpha1"]["interactions"]], ["GLC"])
        self.assertEqual(rows["alpha1"]["ligand_selector"]["resname"], "GLC")
        self.assertEqual(rows["alpha1"]["protein_residues"], 1)
        self.assertEqual(rows["alpha1"]["protonation"], "add")
        self.assertIn("非共价相互作用证据不等同于催化活性", result["method_note"])
        self.assertTrue(Path(out["interactions"]).with_name("plip_work").is_dir())
        # Only the target site survives even though the XML has another ligand with more contacts.
        other = json.loads(Path(out["interactions"]).read_text(encoding="utf-8"))["records"][0]["interactions"][0]
        self.assertEqual(other["identifiers"]["hetid"], "GLC")

    def test_end_to_end_gates_and_within_predictor_nomination(self):
        confs = {}
        for sample, score in {"p1a": 0.90, "p1b": 0.60, "chaiA": 0.95, "betaChai": 0.99}.items():
            path = self.case / f"{sample}.json"
            path.write_text(json.dumps({"ranking_score": score}), encoding="utf-8")
            confs[sample] = path
        manifest = self.calls([
            ("p1a", "E1", "ALPHA", "P1", self.complex_pdb, confs["p1a"]),
            ("p1b", "E1", "ALPHA", "P1", self.complex_pdb, confs["p1b"]),
            ("chaiA", "E1", "ALPHA", "Chai", self.complex_pdb, confs["chaiA"]),
            ("betaChai", "E1", "BETA", "Chai", self.complex_pdb, confs["betaChai"]),
        ])
        first = self.run_op("complexIntake", {"manifest": manifest})
        conf = self.run_op("confidenceQC", {"manifest": first["manifest"]}, {"preferredKeys": "ranking_score,aggregate_score,confidence_score,iptm,ptm"})
        chem = self.run_op("substrateQC", {"manifest": first["manifest"], "library": self.library()})
        geom = self.run_op("geometryQC", {"manifest": first["manifest"], "chemistry": chem["chemistry"], "sites": self.sites()})
        with mock.patch.object(self.cq, "_run_logged", side_effect=self.mock_plip) as run:
            plip = self.run_op("plipQC", {"manifest": first["manifest"], "chemistry": chem["chemistry"]})
        self.assertEqual(run.call_count, 3)
        final = self.run_op("selectComplex", {"manifest": first["manifest"], "confidence": conf["confidence"], "chemistry": chem["chemistry"], "geometry": geom["geometry"], "interactions": plip["interactions"]})
        with Path(final["selected"]).open(encoding="utf-8") as f:
            selected = list(csv.DictReader(f, delimiter="\t"))
        with Path(final["ranking"]).open(encoding="utf-8") as f:
            ranking = {r["sample_id"]: r for r in csv.DictReader(f, delimiter="\t")}
        self.assertEqual(len(selected), 1)
        winner = selected[0]
        self.assertEqual(winner["sample_id"], "chaiA")
        self.assertEqual(winner["predictor"], "Chai")
        self.assertEqual(winner["decision"], "PROVISIONAL_SELECTED")
        self.assertEqual((winner["pair_eligible"], winner["pair_finalists"], winner["pair_samples"]), ("3", "2", "3"))
        self.assertEqual(winner["tie_break_warning"], "true")
        self.assertEqual(winner["within_predictor_rank"], "1")
        self.assertEqual(ranking["p1a"]["gate"], "ELIGIBLE")
        self.assertEqual(ranking["p1a"]["finalist"], "true")
        self.assertEqual(ranking["p1b"]["within_predictor_rank"], "2")
        self.assertEqual(ranking["p1b"]["within_predictor_percentile"], "0.5")
        self.assertEqual(ranking["p1b"]["decision"], "ELIGIBLE_NOT_SELECTED")
        self.assertEqual(ranking["betaChai"]["gate"], "EXCLUDED")
        self.assertIn("CHEMISTRY:FAIL_STEREO_MISMATCH", ranking["betaChai"]["reason"])
        self.assertIn("GEOMETRY:SKIPPED_CHEMISTRY", ranking["betaChai"]["reason"])
        note = Path(final["report"]).read_text(encoding="utf-8")
        self.assertIn("暂定推荐", note)
        self.assertIn("不是实验亲和力或催化活性的证明", note)
        self.assertIn("预测器名称字典序打破平局", note)
        self.assertIn("E1 / BETA：无合格候选", note)


if __name__ == "__main__":
    unittest.main()
