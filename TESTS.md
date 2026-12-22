# Verification and release evidence

## Scope of the 0.2.0 checks

Real code execution was exercised on this Windows machine against the **standalone** workbench and its Python worker. A simulated DSH host exercised the tool surface, sharing, and review flow. A real DSH desktop sidebar was also exercised separately for the 0.2.0 UI changes. The release does not claim an end-to-end live DSH model response or a production-scale research workload.

## Checks reproduced on this Windows release machine

```powershell
node --test tests/editor.test.mjs tests/bridge.test.mjs
# 6 tests, 6 passed, 0 failed
```

- Template graphs, required dependencies, narrow overview checks, branch removal, and inspector type/cycle avoidance.
- Bridge owner authorization and DSH origin checks, non-editor method denial, stale revision rejection, and proposal dismissal/application.
- `node build.mjs` rebuilt `client.js` with no diff from the committed file.

The recorded live 0.2.0 desktop check covered opening the sidebar, adding a tool, connecting files, editing and undoing, saving a revision, a new isolated data copy opening with a sanitized template, switching to English, and reopening a pre-existing tab without showing stale UI. Those checks ran separately in the real DSH Web window and do not substitute for the assertions in this repository.

## Platform-dependent tests

- `node --test tests/workflow.test.mjs` **passed its graph validation cases** (typed connections, cycle detection, required ports, forbidden values, parameter validation) on Windows. Its end-to-end demo reached preflight/run then returned `任务未完成，请检查节点与执行环境`: the two-omics adapter invokes GNU `sort` options on Windows, where the available `sort.exe` is different. `python3` also resolves to the Microsoft Store alias rather than a working Python. Use a Linux host with GNU sort and a PATH-resolvable Python 3 (or set a working Python executable in the profile). Do not treat the Windows end-to-end check as a pass.
- The recorded 0.2.0 real execution on a Linux environment passed all 8 methods of the built-in two-omics flow with 5 shared pairs, Pearson *r* = 0.95692, including failure/downstream blocking, stale approval refusal, correct export, and history. That is prior release evidence, not a rerun from this checkout.

## Requires an installed DSH test host

These tests cannot run from a plain Node checkout without the matching installed DSH dependencies. They are not reported as passing here.

```powershell
$env:TEST_DSH = '1'
node --test tests/plugin.test.mjs

$env:TEST_DSH_MANIFEST = 'C:\path\to\dsh-profile\package.json'
node --test tests/bridge-rpc.test.mjs
```

`TEST_DSH_MANIFEST` must point to a manifest (or equivalent) that can `createRequire(...)('@deepseek-ai/cordis')` and resolve the DSH webserver/client connection packages. It is one-time evidence of compatibility with the installed DSH. Real external adapters require separately installed programs; `TEST_ADAPTERS=1` only applies once those adapters are registered and verified.

## Claim boundaries

Synthetic input is not a biological conclusion. The Open Babel, Foldseek, Gemmi, and SeqKit adapters require the corresponding local tools and registered inputs. A model-generated proposal is never automatically accepted or run. HelixFlow does not add containers, RBAC, remote cancellation, or a general job queue.
