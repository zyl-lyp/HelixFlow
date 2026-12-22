# HelixFlow 0.4.1

A community scientific workflow canvas for DeepSeek Harness. Not an official DeepSeek product. It ships **no research executables, substrates, models, weights, databases, or compute**. Evolving the existing 0.2.0 implementation; earlier architecture notes are retained in Git history. Full Chinese usage and limits: [README.zh-CN.md](README.zh-CN.md).

![HelixFlow 0.4.0 in DeepSeek Harness: top toolbar, science node library, workflow canvas, configuration and AI assistant, and bottom run monitor](assets/helixflow-0.4.0-five-regions.webp)

## Use from the sidebar

Open a conversation and click the **helix icon at bottom left**; the **HelixFlow** right-hand tab shares one saved DAG across conversations. Draft edits stay local to the mounted tab. **＋** adds tools or data inputs; ports have types; drag outputs to inputs or use the inspector. Delete/undo/redo, inspect parameters, fit/arrange, then **Save**. **Move entire workflow (0.4.1)**: click the four-way arrow at the left of the canvas toolbar, then drag any non-button canvas area to pan the whole graph; the active button highlights and the canvas shows a move-mode hint. Press Esc to leave the mode. On a focused canvas, hold Space and drag for a temporary hand gesture; middle-button dragging works without focus. Panning changes only the viewport, never node coordinates, dirty state, connections or the saved revision. Fit resets the view. The **Workflow** drawer switches templates, renames, exports/imports, and manages the versioned library. A stale save/chat request shows the conflict rather than silently overwriting or inserting a request based on outdated data.

**Edit with chat** saves if needed, checks for conflicts, and inserts a request into the DSH composer; you review and send it. `helix_canvas` reads the saved DAG/catalog. `helix_propose` stages a complete DAG with reason, optional assumptions/recommended values and clarification questions; `graph:null` + questions is allowed. Questions describe what needs confirmation; saving a proposed graph is not scientific approval or run authorization. `helix_status` reads recent runs. Staged changes require human review in the tab. A proposal based on an older `rev` cannot be applied.

Open **▶ Run workflow**, choose the target, **Check target and plan**, inspect commands/inputs/target, tick confirmation, and **Confirm and run**. The short-lived ticket is bound to the saved `rev`, target and plan. Changes or another target require rechecking. Placeholder inputs are rejected; never silently substituted with demonstration data. The drawer polls every 2s: per-node state/time/reused badge/error, bounded artifact retrieval. Pause is cooperative; cancel terminates local process trees. Completed, failed and cancelled records can feed a fresh confirmed resume which reuses verified matching outputs. History is display/readback, not automatic restoration of the canvas. Only the latest 50 runs persist; the drawer lists 12.

The standalone `node server.mjs` still works with `#token` and a separate `HELIX_HOME`; do not point two servers at the same home. Browser-owner-only RPC includes `check/run/result/file/pause/cancel/templateSave/templateDelete`. Model tools cannot run/cancel. Optional standalone direct LLM mode uses `HELIX_API_KEY`; DSH chat edit does not require that key. Never put secrets in workflow/template metadata.

## 0.4.1: move the whole workflow

The four-way arrow at the far left of the canvas toolbar toggles an explicit hand/pan mode. Drag a node body, an edge, or empty canvas to move the whole workflow together; node settings buttons remain clickable in this mode. Panning is view-only: it keeps node coordinates, graph revision, saved/dirty state and selection unchanged. The Fit control resets the viewport. While the canvas is focused, hold Space for temporary pan and release to return; middle-button drag pans without needing focus. The icon button uses `aria-pressed` and the canvas shows a visible pan hint for keyboard/screen-reader users.

## 0.4.0: five-region workbench

Version 0.4.0 reorganizes the existing 0.3.0 right-hand tab into a five-region layout without changing the saved DAG, preflight, execution protocol, or template format. It targets at least a 1024 px desktop window; narrower viewports can scroll rather than overlap.

| Region | Location and behavior |
|---|---|
| Top toolbar | Saved workflow title, dirty/saved badge, and node summary on the left; **Edit with chat**, **Save**, and **▶ Run workflow** on the right. |
| Science node library | **Nodes** and **Templates** tabs. Nodes are searchable by name/type/description, show typed ports, and have a ＋ action to add to the draft. Templates list built-ins and saved versions. |
| Central workflow canvas | Its own scrolling viewport renders the DAG with nodes, branches and connections. Toolbar keeps fit, zoom in/out, auto-layout, undo, redo and remove. |
| Configuration and AI assistant | **AI assistant** and **Node settings** tabs. The assistant shows current context, a natural-language requirement box, quick prompts, an explanation of inputs/outputs, and human-AI boundaries. Node settings shows the selected node's parameters and ports. |
| Bottom run monitor | Collapsible dock with **Run, Steps, Logs, Results, Resources** tabs. Run retains target selection, preflight, confirmed execution and recent runs; the other tabs surface structured step status, logs, artifacts and resource samples. |

The assistant's insert action still hands a request to the host DSH composer; a human sends it and reviews any proposal. It never auto-executes. Empty states explain when a run has not started or an older run reported no step/log/artifact/resource data. The execution and scientific boundaries below still apply.

## Retained 0.3.0 capabilities — and what is not claimed

| Area | Available | Not implemented / boundary |
|---|---|---|
| NL authoring | Saved graph + registered catalog as agent context; validated complete-graph proposals, before/after inspection, questions/assumptions | No guarantee of arbitrary research planning, no automatic scientific decision or model-quality guarantee; host account quota applies |
| Discovery/registration | Registered tool declaration: typed ports, argv, bounded params; preflight resolves executable; validated configs can be saved as templates | No automatic GitHub/paper discovery, adapter synthesis, installation, model/database provisioning or auto-approval |
| Unified visual model | Canvas, proposals, templates, import/export share `{name,nodes}`; typed `upstream.output → node.input` edges; draft undo and optimistic concurrency | Fixed registered tools; no arbitrary shell templates, generic loops/conditionals; branch parallelism comes from DAG dependencies |
| Node variety | File inputs, deterministic built-ins (scale/merge/correlate/sort/audit/FASTA/score QC/report plus substrate chemistry, confidence extraction, catalytic geometry, PLIP and pair-wise evidence selection) and external CLI adapters | General Agent/Subagent, Skill, MCP, R/Shell script, DB/query, LLM-analysis and human review **executors are not implemented**; do not edit a template to invent commands |
| Discovery/preflight/runner | Resolves programs/inputs/output root; cycle/port/type/range checks; one active run per home; parallel independent nodes; local host or existing SSH profile | Not Slurm/Nextflow/container isolation/GPU quota. Host account permissions apply; resource checks are deliberately limited |
| Control | Cooperative pause between dispatches; resume queue; cancel process tree; explicit confirm to retry/resume; interval polling; bounded retrieval; hash verification | Running Python steps cannot be pre-empted; no HPC checkpoint; SSH interruption can leave status unknown and requires investigation; resume targets active service |
| Knowledge reuse | Library saves named versions with UUID, description/export/import; per-node reuse verifies tool, params, input connections, input SHA-256, engine and program executable fingerprint, output sizes/hashes, copies outputs to the new run directory | Only reads same-home/same-profile prior `manifest.json`. Does not fingerprint dynamic libraries, model weights put in place, DB contents or nondeterministic GPU/network effects. No environment/data/approval logs in packs; max 100 library versions |

### Safe reuse mechanism

Each node records `tool`, full `params`, `inputs`, `inputHashes`, `engine` (worker + core logic + registry + Python executable/version), and `program` (builtin engine, or real resolved executable path + streamed executable content SHA-256 for an external CLI). A resumed run accepts a node only if all these match, declared outputs exist and every old output passes size/hash checks. It copies into the **new** run directory and verifies again. Renaming a node preserves matching; changing a branch parameter reruns that branch and affected descendants while an independent branch can reuse. `resumeFrom` from another home/profile is rejected. Replacing an external model/database in place without changing the executable is outside this mechanism: use another profile/home or clear/revalidate those runs.

### Template library

The library lives in the local `HELIX_HOME/studio.json`, not the built-in `templates.json`. Exported packs use this structure (up to 200 KB):

```json
{
  "schema": "helixflow.template/v1",
  "name": "Paired association · reviewed",
  "version": "1.2.0",
  "description": "Scope, data preconditions and limitations; no data or secrets",
  "graph": {"name": "Paired analysis", "nodes": [
    {"id": "seq", "tool": "source", "dataset": "variants"},
    {"id": "dedup", "tool": "seqkit", "inputs": {"fasta": "seq.file"}}
  ]}
}
```

Name 1–90 chars, version 1–40 `[A-Za-z0-9._+-]`, description up to 600. Saving adds a UUID version; identical version labels do not overwrite history. Packs carry only graph, explicit node parameters/layout and template metadata — no executable code, inputs, environment, credentials, approvals, results or logs. Import validates and adds a library item without switching the canvas or executing. Loading is a draft requiring save/precheck/confirmation. Delete requires confirmation. Administrators register executable paths in the target profile; templates cannot supply arbitrary argv.

## Built-in templates and scientific boundaries

- **Dual-omics association**: synthetic TSV, unique sample IDs/finite values; raw/Z-score/average-rank transforms, shared-ID match, Pearson r. Demo n=5, r≈0.95692: a demonstration only, no causal claim, p-value or multiple-testing correction. Ranking common samples first is not necessarily Spearman.
- **Protein design review**: FASTA QC and threshold on pre-existing scores; neither protein generation nor proof of folding/activity. SeqKit needs a registered executable.
- **Computational chemistry**: Open Babel canonical SMILES and file audit, not a chemical correctness verdict.
- **Foldseek comparison**: real registered executable + two CIF files; no bundled structural database. Empty hit files allowed. Audit is not proof of homology.
- **Gemmi pocket distances**: real registered adapter; bundled synthetic coordinates only demonstration. No symmetry expansion or bond/catalysis inferences.
- **Riff-Diff from-scratch design**: 8-node planning demonstration. Six Riff-Diff nodes only create `status: not_run` handoff plans/commands; they **do not invoke RFdiffusion, change structures or launch GPU jobs**. Registered theozyme PDB/config required. Run actual upstream software in a reviewed environment outside this plugin; output is not validated here.
- **Complex-structure evidence workflow** (added in 0.3.0): deterministic QC over existing predicted protein–ligand complexes. It consumes a prediction manifest, a single-molecule reference SMILES library and per-enzyme geometry thresholds; it does not invoke Boltz-2, Chai-1, Protenix or any prediction engine, and ships no GH78/GH106 thresholds.

### Complex-structure evidence workflow

Select the built-in **Complex-structure evidence** template in the Workflow drawer (Chinese UI label begins `复合物结构证据`), register the three absolute input paths, save, precheck and confirm the run. One manifest row represents one candidate structure; any number of predictors and replicate structures per enzyme–substrate pair can share the graph.

1. **Prediction manifest TSV**: required columns `sample_id`, `enzyme_id`, `substrate_id`, `predictor`, `structure_path`; optional `confidence_path`, `ligand_selector`, `ligand_chain`, `ligand_resname`, `ligand_resseq`, `replicate`, `notes`. Structures are absolute `.pdb/.cif/.mmcif` paths. Confidence sources must be explicit `.json` or `.npz` paths. `ligand_selector` is `CHAIN:RESNAME:RESSEQ` with optional `:ICODE`, or can be resolved from manifest/library ligand fields. Missing or ambiguous ligands fail rather than guessed.
2. **Reference substrate library TSV**: required `substrate_id`, `name`, `smiles`; optional `ligand_chain`, `ligand_resname`, `ligand_resseq`. Use a single neutral/specified molecule with explicit protonation, tautomer and stereochemistry (including alpha/beta anomers). RDKit parses the reference and Gemmi reads the predicted ligand. `substrateQC` compares elements, heavy-atom connectivity reconstructed from predicted coordinates, and stereochemistry assigned from those coordinates. Only a specified reference with matching connectivity/stereo is `PASS`; unspecified reference stereo yields `REVIEW_REFERENCE_STEREO_UNSPECIFIED`, and wrong anomer yields `FAIL_STEREO_MISMATCH`. This is ligand identity/geometry QC, not a quantum-chemical or mechanistic proof.
3. **Geometry rule JSON**: `{"schema":"helixflow.geometry-sites/v1","enzymes":{"GH78_E1":{"distances":[{"id":"d_OA","ligand_atom":"O4","protein":{"chain":"A","resname":"ASP","resseq":123,"atom":"OD1"},"min":2.4,"max":3.6,"ideal":2.8}],"angles":[],"dihedrals":[]}}}`. Distances use `ligand_atom` plus one protein atom; angle/dihedral `atoms` contain 3/4 selectors (`ligand_atom` or protein atom object with `chain`, `resname`, `resseq`, `atom`, optional `icode`). Only configured measurements are computed. A threshold must be explicitly provided to PASS; absent rules, atoms or thresholds do not pass. The researcher must confirm reaction atom roles and ranges against the relevant GH78/GH106 retaining/inverting mechanism, protonation state and literature. The engine has no baked-in catalytic rules.
4. **Evidence nodes**: `confidenceQC` extracts finite numeric values from each candidate's JSON/NPZ, preferring `ranking_score → aggregate_score → confidence_score → iptm → ptm` by default (`preferredKeys` adjustable); arrays are summarized and missing scores are not replaced with zero. `geometryQC` evaluates only chemistry-PASS candidates. `plipQC` runs local PLIP 3.0.2 on a cleaned first-model protein/target-ligand PDB (default `timeoutSec=120`, `protonation=add`; `as_is` uses existing hydrogens) and stores parsed interaction atom pairs/type counts plus logs. PLIP desktop is Windows-compatible here via the project analysis environment. `complexIntake` validates IDs/paths and counts candidates only.
5. **Pair-wise provisional ranking**: hard gates require chemistry `PASS`, extractable finite-primary confidence, all configured geometry `PASS`, and PLIP `OK`; anything missing/failing is excluded with explicit reasons. `selectComplex` nominates only highest-native-confidence candidates within each enzyme–substrate pair **and each predictor** (ties all kept). Across predictors, finalists are ordered by mean geometry closeness (`1 - |value-ideal|/max(|ideal-min|,|ideal-max|)` for measured passing items with `ideal`; otherwise 1) → number of PLIP interaction classes with nonzero count → within-predictor confidence percentile → predictor name lexicographic order. Predictor-name tie-break is deterministic only, flagged `tie_break_warning`, and requires human review. Total PLIP contacts are reported but are **not** a ranking key and are not binding affinity.
6. **Outputs**: `selected.tsv` has at most one `PROVISIONAL_SELECTED` row for each pair with at least one finalist; empty is valid. `ranking.tsv` lists every candidate's gate/reason/confidence/geometry/PLIP evidence and nomination state. `report.md` summarizes unresolved pairs, exclusion categories and tie warnings. Upstream structured JSON/reports and `plip_work/` (cleaned PDB, XML, log) remain in the run directory for audit.

The repository's default `config.json` is portable: its local profile uses `python3` from PATH and contains no personal paths, environments or model weights. Before using the complex-evidence template, prepare Python and the required compatible packages for your machine (for example a local `.venv-analysis` with the appropriate platform builds of PLIP, RDKit, Gemmi and NumPy; versions verified on the development host were PLIP 3.0.2, RDKit 2026.09.1, Gemmi 0.7.5 and NumPy 2.4.6), then set `local.python` to that environment's absolute path. `.venv*/` is gitignored; these versions are test evidence, not an automatic installation guarantee. This pipeline audits predicted structures; it does not assert catalytic activity or replace experiment/free-energy calculations. No real user predictions or GH78/GH106 thresholds are bundled; supply the paths/rules before running.

## Execution, security and limits

Graphs accept only registered built-in steps or external `argv` tools; executable registration grants the service account's privileges. Node-level sandbox, tenant RBAC, cost quota and untrusted-data isolation are absent. Default local profile uses `runs/` under the service working directory and its Node/Python; external executables may be registered in profile `executables` or via `admin.mjs exec`. SSH targets use existing user-configured profiles; host key policy applies. One active run/home, `parallel` bounds workers, `timeout` bounds an external subprocess only (not total remote/SSH runtime or full pipeline); no resource-isolated containers or automatic long-running checkpoint/restore. Cancellation is checked between dispatches; process-tree kill is best-effort and the final record must be verified. Interrupted remote service can yield `unknown`, not false success. No automatic retry policy beyond fresh-confirmed resume from matching outputs. Tool protocols and status are versioned with this package; plugin installation/profile upgrade is separate from the fixed-size library. No team template sharing service is built in; sharing means explicitly exporting and importing a pack.

## Verification

```powershell
node build.mjs
node --check client.js
$env:HELIX_TEST_PYTHON = 'C:\path\to\python.exe'
node --test tests/studio.test.mjs
node --test tests/bridge.test.mjs tests/editor.test.mjs tests/riffdiff.test.mjs
```

See [TESTS.md](TESTS.md) for exact recorded scope/results. Isolated temporary-home integration tests exercise real local execution, versioned template persistence, question proposals, full/partial reuse, output-digest and executable-change invalidation, cancellation records and pause/resume. They do not test live model planning, remote GPU jobs, real Riff-Diff or production research correctness.
