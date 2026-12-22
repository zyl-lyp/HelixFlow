# HelixFlow 0.2.0

**A scientific workflow canvas for DeepSeek Harness.** Build and review a file-driven DAG in a side panel, then run it only after the plan is checked and confirmed.

![HelixFlow in the DeepSeek Harness sidebar](assets/helixflow-desktop.png)

> A community plugin for DeepSeek Harness. It is not an official DeepSeek product and ships no research tools, models, weights, or databases. Tested with DeepSeek Harness `0.3.0-rc.4`.

## What it is

HelixFlow gives a conversation a shared, editable scientific workflow. A researcher or an assistant can propose changes; people review the change against the saved graph before applying it. Each node is a registered tool or an input file, and each connection is a typed file port.

| Piece | Purpose |
|---|---|
| **Canvas sidebar** | Add tools and files, choose categories, wire ports, change parameters, undo, or save a new revision. |
| **Chat edit** | Describe a change in your own words. HelixFlow fills the conversation input so you can review and send the request. A reply can be staged as a change proposal. |
| **Review gate** | Compare the proposed graph with what is saved. Apply or dismiss it yourself. Execution is a separate, explicitly confirmed action. |
| **Approval-gated runner** | Preflight the graph, show the plan, confirm it, then run independent nodes on the plugin host or an OpenSSH target. Inspect node failures and retrieve results. |

The plugin registers three host tools for agents: `helix_canvas` reads the saved graph and tool catalog, `helix_propose` stages a complete graph for review, and `helix_status` reads recent run status. None of the tools starts a computation.

## Install in DeepSeek Harness

Requires the DSH Web client with a right sidebar, a Node.js host, and Python if the workflow calls Python tools.

Clone the repository into a folder on the DSH host, then register it as a local plugin in your DSH profile. If your installation provides a plugin-manager interface, use **Add plugin → Local** with the folder path. From a shell, the profile's `package.json` dependency can point to the folder:

```json
{
  "dependencies": {
    "dsh-plugin-helixflow": "link:/absolute/path/to/HelixFlow"
  }
}
```

Also include `dsh-plugin-helixflow` in the profile's bundle list, then reload the DSH window. On Windows, use forward slashes in a `link:` path. The desktop profile used during development had the same link at `dsh-plugin-helixflow` and enabled the bundle. The package also declares a DSH bundle patch in `cordis.patch.yml`.

- Click the **double-helix icon in the left sidebar** and use the right-hand **HelixFlow** tab. Select a template or start from a blank graph.
- To build by hand, press **＋**, search the object library, select a node, and drag from its output port to another node's input. Try **Fit view** on the four-corner control. Edit a node through its pencil or double-click. The main toolbar also has undo, redo, delete, and add.
- To save, use the save control. Explicitly saving publishes a new revision; other windows and assistants do not see unapplied edits. Export/import is available for moving a definition between installations with the same static tool and file IDs.
- In **Chat edit**, enter your requirement and press the action that puts it in the conversation; check the wording, then send it. Open the proposal review and compare the proposed fields when the response arrives. The proposal is not applied automatically. Chat calls read the *saved* graph; a proposal cannot overwrite unsaved local edits. A stale proposal must be discarded and generated again.

### Side-panel review details

The side panel reuses DSH's authentication and its generated tab component. It shares the saved graph with the standalone server in this repository, but the panel itself does not expose `run`, `check`, `file`, `result`, `ai`, or `paste` to the Web RPC. Those are owner-authenticated HTTP operations of the standalone server or plugin host.

The bridge makes the shared editing methods available only to the DSH **owner** principal on its origin. Other principals, disallowed methods, overlarge requests, and calls after unload are rejected. This is not a container or a privilege boundary against other code running as the same OS account.

## Run the standalone workbench

The original browser workbench remains available for editing, running, and testing. It is the only built-in way to start a run.

```bash
cd HelixFlow
node --version        # 22+ for the standalone workbench
python3 --version     # 3.10+
node admin.mjs check
node --test tests/editor.test.mjs tests/bridge.test.mjs
bash start.sh # use a Linux shell; choose HELIX_PORT if 18766 is in use
```

The start script uses Node and the current workspace by default. On Linux, keep the terminal running; the page links are printed with a per-launch access code. **Do not forward that URL or listen on a public interface.** By default the workbench listens on `127.0.0.1:18766`, and HELIX_HOME defaults to `~/.helixflow`, with profiles and run folders from [config.json](config.json). `start.sh` is the Linux launcher; from Windows use `node admin.mjs check` and `node server.mjs` in PowerShell after setting up an equivalent profile, or run inside WSL.

Open the **private link printed by the running process** on the computer where the service is. For a Windows browser, forward only the port through SSH, then open the link from that same terminal with its `#` access code intact:

```powershell
ssh -N -o ExitOnForwardFailure=yes -L 127.0.0.1:18766:127.0.0.1:18766 user@SERVER
```

Pick the **two-omics correlation** template and press **Preflight & run** (the visible button label may be in Chinese). Confirm the plan. The demo needs no network, key, or LLM: it uses the built-in inputs, Python standard-library scripts, and GNU `sort`. Its synthetic table produces five pairs with Pearson *r* = 0.95692. Read the report from the run history. The data are synthetic; they are not a scientific conclusion.

The standalone server is single-user and single-workspace by default. Historic revisions, the open proposal, and runs share HELIX_HOME. Use one server per home and do not run a second standalone service on the same home as a running DSH plugin.

### Using the older harness launcher

From a checkout with `@deepseek-ai/dsh@0.3.0-rc.4` and `@deepseek-ai/dsh-tools@0.3.0-rc.4` installed into the plugin folder:

```bash
npm install --no-save --no-audit --no-fund @deepseek-ai/dsh@0.3.0-rc.4 @deepseek-ai/dsh-tools@0.3.0-rc.4
bash start-harness.sh
```

The launcher writes a local `cordis.yml` referencing this directory and starts DSH with a patch. It is a standalone launcher, not a duplicate of the already running DSH desktop application. Prefer the desktop sidebar when available and do not start two servers on the same HELIX_HOME. See the original Chinese [installation and operations notes](README.zh-CN.md) for details and limitations.

## Model participation

In plugin mode, **Chat edit** inserts a request in the DSH conversation: the assistant uses its existing model and tools according to your DSH permissions. No HelixFlow API key is required for this path.

The standalone workbench can instead build a prompt for another model, or call the DeepSeek Chat Completions API to generate a JSON proposal when you explicitly set `HELIX_API_KEY`. It is a separate credential and sends your instruction and graph metadata to `api.deepseek.com`; it can incur charges. This does not start computations. The sample `example-proposal.json` exercises offline review without a model call. Real model cost, connectivity, and output quality were not tested; simulated proposals and tool calls were used for the release checks.

## A minimal DSH conversation

1. Open HelixFlow, select a template, and **save** it.
2. Ask the assistant to read `helix_canvas` and describe or validate the graph. Read the returned revision; do not guess it.
3. Ask it to submit `helix_propose` with that exact revision, a `reason`, and the full graph. A proposal is only staged: the saved graph and active runs do not change.
4. Open **Review proposal**, inspect the differences, then apply or dismiss it. Saving the applied proposal produces a new revision and invalidates an older one.
5. Run only through the standalone workbench's **check → confirm** flow. Check `helix_status` for node state; it does not start or cancel a job.

## Workflow model and guardrails

- A graph has named nodes, each a registered tool or data source. Edges bind output ports to input ports of matching declared type. Data is passed **by file**, not as inline values.
- A graph is validated for unknown tools or parameters, malformed identifiers, missing required inputs, port type mismatch, and cycles. A saved draft may be incomplete; a proposal and a preflight require a valid complete graph.
- Running waits for all prerequisites. Independent branches may run in parallel. Failed downstream nodes become `blocked` and independent work can continue. Runs write to new run folders; a previous output is not reused.
- A check produces a ticket for that exact revision and profile; submitting a run still requires confirmation. A changed graph cannot reuse a stale ticket. A completed job's result can be retrieved within the workbench's size limits after hash verification.
- **Tools are not auto-installed.** They must be executable by the service account, and real data has to be registered with `admin.mjs bind`. Fixed executable argv arrays and declared parameters are used; no arbitrary shell is exposed in a node definition. Example registrations and an SSH configuration sample are in the original notes. Check program paths and data permissions first.

### Built-in templates

1. **Two-omics correlation.** Takes two single-value TSV files (`sample_id` and `value`), computes intersect samples and Pearson correlation, optionally transforms input values first. No multiple-testing correction, batch correction, or causal inference.
2. **Protein-design QC.** Applies length alphabets, IDs, and scores to FASTA candidates. It does not design proteins or prove activity.
3. **Molecule normalization.** Uses Open Babel if registered, producing canonical SMILES and a checksum for two example inputs. Validate stereochemistry, charge, and compositions for real molecules.
4. **Structure search.** Foldseek takes a reference and candidate CIF and reports hits; no database is bundled. The audit step checks files, not biological function.
5. **Gemmi pocket distances.** A synthetic coordinates example if a Gemmi adapter is installed. It is not a real protein structure or a docking program. Substitute registered inputs and ligand choice for a real case.

Treat the sample data and outputs as examples, not scientific evidence. The original notes include full parameter, adapter, and registry details.

## Data and security boundaries

- Only file paths and graph definitions live in the workspace; external tool execution uses the permissions of the account running the service. There is no container sandbox, per-node sandbox, team RBAC, or cost quota.
- A registered program receives files in its node folder and may read anything that account can. Inputs are symlinked: only register trusted programs that do not modify inputs, and make inputs read-only when you can. Results include local paths; do not publish run logs or private records.
- Keep API keys in environment variables and never in graph parameters, tool templates, or repository files. The private workbench access code belongs to a running process, not to a checked-in config.
- Time limits apply to individual external processes, not the whole run. There is no graphical cancel button; investigate a failed/stalled task before retrying. The runner is a single-user hand-operated scheduler, not a HPC or job-queue system.
- Larger or specialized jobs need an adapter, streaming, or external scheduling. If a plugin tab is missing in another DSH version or host, verify the DSH client/sidebar APIs before assuming the current UI API still applies.

## Development and verification

```bash
node build.mjs                         # regenerate client.js after editing ui/ or bridge.mjs
node --test tests/editor.test.mjs tests/bridge.test.mjs
TEST_DSH=1 node --test tests/plugin.test.mjs
TEST_DSH_MANIFEST=/path/to/profile/package.json node --test tests/bridge-rpc.test.mjs
# Optional after registering real adapters/programs:
TEST_ADAPTERS=1 node --test tests/adapters.test.mjs
node --test tests/workflow.test.mjs     # on a Linux host with GNU sort and python3
```

See [TESTS.md](TESTS.md) for the evidence behind these instructions. The unit/editor and bridge tests were rerun on the Windows release machine. The full workflow example is a Linux design target: the Windows run failed at the GNU `sort` step, not at graph validation.

## More about the design

HelixFlow is a deliberately human-in-the-loop research collaboration tool rather than an autonomous lab manager. In the DSH panel the natural-language route edits a task graph; validation is structural, not a review of a proposed method's scientific validity. Use code review or a domain peer for that. We recommend explicitly checking the tool version, input schema, and output compared with the claim.

- [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) · [Cordis plugins](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/index.md) · [Tool definition docs](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/tool.md)
- [DeepSeek JSON output](https://api-docs.deepseek.com/guides/json_mode/) · [Foldseek](https://github.com/steineggerlab/foldseek) · [Gemmi](https://gemmi.readthedocs.io/en/latest/mol.html) · [Open Babel](https://openbabel.org/docs/Command-line_tools/babel.html) · [SeqKit](https://bioinf.shenwei.me/seqkit/usage/)

中文安装、原理、适配和限制说明见 [README.zh-CN.md](README.zh-CN.md).
