const hfCardW = 184, hfCardH = 94

function arrange(graph, direction='horizontal') {
  const byId = new Map(graph.nodes.map(n => [n.id, n])), levels = new Map(), visiting = new Set()
  function depth(n) {
    if (levels.has(n.id)) return levels.get(n.id)
    if (visiting.has(n.id)) throw Error(t('流程中有环路', 'Workflow contains a cycle'))
    visiting.add(n.id)
    let d = 0
    for (const ref of Object.values(n.inputs || {})) {
      const prev = byId.get(ref.split('.')[0])
      if (prev) d = Math.max(d, depth(prev) + 1)
    }
    visiting.delete(n.id)
    levels.set(n.id, d)
    return d
  }
  const columns = []
  for (const n of graph.nodes) (columns[depth(n)] ??= []).push(n)
  const positions = new Map()
  columns.forEach((col, i) => col.forEach((n, j) => {
    positions.set(n.id, direction === 'vertical'
      ? { x: (j - (col.length - 1) / 2) * 222, y: i * 148 }
      : { x: i * 252, y: (j - (col.length - 1) / 2) * 160 })
  }))
  return { ...graph, nodes: graph.nodes.map(n => ({ ...n, ...positions.get(n.id) })) }
}

function fitView(graph, width, height, overview=false) {
  const nodes = graph.nodes
  if (!nodes.length) return { x: width / 2 - hfCardW / 2, y: height / 2 - hfCardH / 2, z: 1 }
  const xs = nodes.map(n => n.x || 0), ys = nodes.map(n => n.y || 0)
  const x = Math.min(...xs), y = Math.min(...ys)
  const w = Math.max(...xs) - x + hfCardW, hgt = Math.max(...ys) - y + hfCardH
  const z = Math.max(overview ? .001 : width < 680 ? .28 : .48, Math.min(1.12, (width - 72) / w, (height - 148) / hgt))
  return { x: Math.max(28, (width - w * z) / 2) - x * z, y: Math.max(68, (height - hgt * z) / 2) - y * z, z }
}

// Panning is a viewport-only operation: graph coordinates, selection and revision stay untouched.
function panView(view, dx, dy) {
  return { ...view, x: view.x + dx, y: view.y + dy }
}

function hfInk(tool, type) {
  if (tool === 'source') return ({ fasta: '#4675cf', cif: '#825bd1', smi: '#cc7228' })[type] || '#138e80'
  return ({ scale: '#4775d4', merge: '#875bc9', correlate: '#d07c22', sort: '#bf7625',
    report: '#138d79', audit: '#467489', fasta: '#397ad0', design: '#9358be', seqkit: '#4479bd',
    foldseek: '#8362cb', pocket: '#9c58a6', obabel: '#c56a30' })[tool] || '#39889a'
}

function Glyph({ tool, type }) {
  const ink = hfInk(tool, type)
  const shapes = {
    source: 'M14 2.5H6a2 2 0 0 0-2 2v15a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-11L14 2.5Zm0 0v6h6M8 13h8M8 17h5',
    table: 'M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2ZM3 9h18M3 14.5h18M9 9v11',
    scale: 'M3 10v4m4.5-9v14M12 2v20m4.5-15v10M21 9v6',
    merge: 'M3 5h2c6 0 5 7 11 7h5m-4-4 4 4-4 4M3 19h2c4 0 5-4 6-5',
    correlate: 'M3 3v17h18M6 15l5-6 4 3 6-8m-5 0h5v5',
    sort: 'M5 4v16m-3-3 3 3 3-3M11 5h10M11 10h7M11 15h4M11 20h1',
    report: 'M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9l-6-6Zm0 0v6h6M8 17v-3m4 3v-6m4 6v-4',
    audit: 'M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6M7 10l2 2 4-4',
    fasta: 'M5 2c0 10 14 10 14 20M19 2C19 12 5 12 5 22M6 5h12M6 19h12M9 9h6M9 15h6',
    design: 'm12 2 2.7 7.3L22 12l-7.3 2.7L12 22l-2.7-7.3L2 12l7.3-2.7ZM19 2v4m-2-2h4',
    seqkit: 'M10 6h11M10 12h11M10 18h11M3 5l1.5 1.5L7 4M3 11l1.5 1.5L7 10M3 17l1.5 1.5L7 16',
    cif: 'm12 2 9 5v10l-9 5-9-5V7l9-5ZM3 7l9 5 9-5m-9 5v10',
    foldseek: 'M3 7c1-7 13-4 10 2S1 8 3 15s8 5 9 2m8-4a4 4 0 1 1-8 0 4 4 0 1 1 8 0Zm-1 3 3 4',
    pocket: 'M12 2v5m0 10v5M2 12h5m10 0h5M20 12a8 8 0 1 1-16 0 8 8 0 0 1 16 0ZM14 12a2 2 0 1 1-4 0 2 2 0 0 1 4 0Z',
    obabel: 'm10 4 7 4v8l-7 4-7-4V8l7-4Zm7 4 4-3m-4 11 4 3M6 10v4m5 2 3-2'
  }
  const key = tool === 'source' ? (type === 'smi' ? 'obabel' : type) : tool
  return h('span', { style: { display: 'inline-grid', placeItems: 'center', flex: '0 0 34px', width: 34, height: 34, borderRadius: 10, background: ink + '1c', color: `color-mix(in srgb, ${ink} 85%, var(--hf-text))` } },
    h('svg', { width: 21, height: 21, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 1.75, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true }, h('path', { d: shapes[key] || shapes.source })))
}

function Graph({ graph, setGraph, D, sel, select, edit, notify, view, setView, status, vertical = false, onManualMove, panTool = false, setPanTool }) {
  const root = React.useRef(null), drag = React.useRef(null), space = React.useRef(false)
  const [size, resize] = React.useState([900, 520]), [moving, move] = React.useState(null), [wire, link] = React.useState(null)
  const [panning, setPanning] = React.useState(false), [spaceHeld, setSpaceHeld] = React.useState(false)
  const g = React.useMemo(() => graph.nodes.some(n => n.x == null || n.y == null) ? arrange(graph) : graph, [graph])
  const v = view || fitView(g, ...size), latest = React.useRef(null)
  const panStop = React.useRef(null)
  latest.current = { v, setView, panTool, setPanTool }
  function stopPan() { panStop.current?.(); panStop.current = null }
  React.useEffect(() => () => stopPan(), [])
  React.useEffect(() => {
    const el = root.current
    const observer = new ResizeObserver(() => resize([el.clientWidth, el.clientHeight]))
    observer.observe(el)
    function wheel(e) {
      e.preventDefault()
      if (drag.current) return
      const { v, setView } = latest.current, r = el.getBoundingClientRect()
      const x = e.clientX - r.left, y = e.clientY - r.top
      const z = Math.max(.12, Math.min(2.5, v.z * Math.exp(-Math.sign(e.deltaY) * .115)))
      setView({ x: x - (x - v.x) * z / v.z, y: y - (y - v.y) * z / v.z, z })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => { observer.disconnect(); el.removeEventListener('wheel', wheel) }
  }, [])
  React.useEffect(() => { link(null); move(null); drag.current = null; setPanning(false); stopPan() }, [graph])
  React.useEffect(() => {
    if (!panTool) return
    const doc = root.current.ownerDocument
    const exit = e => {
      if (e.key !== 'Escape') return
      drag.current = null
      setPanning(false)
      stopPan()
      latest.current.setPanTool(false)
    }
    doc.addEventListener('keydown', exit, true)
    return () => doc.removeEventListener('keydown', exit, true)
  }, [panTool])
  const nodes = g.nodes.map(n => moving?.id === n.id ? { ...n, ...moving } : n)
  const byId = new Map(nodes.map(n => [n.id, n]))
  const outputs = n => n.tool === 'source' ? { file: D.datasets[n.dataset].type } : D.tools[n.tool].outputs
  const inputs = n => D.tools[n.tool].inputs
  const at = (n, port, input) => {
    const ports = Object.keys(input ? inputs(n) : outputs(n))
    if (vertical) return [n.x + hfCardW / 2 + (ports.indexOf(port) - (ports.length - 1) / 2) * 34, n.y + (input ? 0 : hfCardH)]
    return [n.x + (input ? 0 : hfCardW), n.y + hfCardH / 2 + (ports.indexOf(port) - (ports.length - 1) / 2) * 25]
  }
  function connect(from, target) {
    link(null)
    const [id, port] = target.split('.'), n = byId.get(id), src = byId.get(from.id)
    if (!src || !n) return
    const want = inputs(n)[port], got = outputs(src)[from.port]
    if (want !== '*' && want !== got) return notify(t(`需要 ${want}，收到 ${got}`, `Expected ${want}, received ${got}`))
    const seen = new Set()
    function reaches(a) {
      if (!a || seen.has(a.id)) return false
      seen.add(a.id)
      return a.id === id || Object.values(a.inputs || {}).some(ref => reaches(byId.get(ref.split('.')[0])))
    }
    if (reaches(src)) return notify(t('这条连线会形成环路', 'This connection would create a cycle'))
    const ref = from.id + '.' + from.port
    if (n.inputs?.[port] !== ref) setGraph({ ...g, nodes: g.nodes.map(a => a.id === id ? { ...a, inputs: { ...a.inputs, [port]: ref } } : a) })
    select(id)
  }
  function start(e) {
    if (drag.current || (e.button !== 0 && e.button !== 1)) return
    const el = root.current, data = e.target.closest('[data-hf-in],[data-hf-out],[data-hf-node],[data-hf-edge]')?.dataset || {}
    // The node settings button stays clickable in hand mode; every other canvas surface is draggable.
    if (e.button === 0 && e.target.closest('[data-hf-edit]')) return
    el.focus({ preventScroll: true })
    if (latest.current.panTool || space.current || e.button === 1) {
      e.preventDefault()
      drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, v: latest.current.v, pan: true }
      setPanning(true)
      // Track the gesture on the document too: zooming/panning rerenders the canvas and
      // the pointer may cross a node or leave the viewport while the button is held.
      stopPan()
      const doc = el.ownerDocument
      const onMove = ev => {
        const d = drag.current
        if (!d?.pan || d.pointer !== ev.pointerId) return
        const dx = ev.clientX - d.x, dy = ev.clientY - d.y
        if (Math.hypot(dx, dy) < 4) return
        d.moved = true
        latest.current.setView(panView(d.v, dx, dy))
      }
      const onEnd = ev => {
        const d = drag.current
        if (!d?.pan || d.pointer !== ev.pointerId) return
        drag.current = null
        setPanning(false)
        stopPan()
      }
      const stop = () => {
        doc.removeEventListener('pointermove', onMove, true)
        doc.removeEventListener('pointerup', onEnd, true)
        doc.removeEventListener('pointercancel', onEnd, true)
      }
      doc.addEventListener('pointermove', onMove, true)
      doc.addEventListener('pointerup', onEnd, true)
      doc.addEventListener('pointercancel', onEnd, true)
      panStop.current = stop
      return
    }
    if (data.hfIn) return wire ? connect(wire, data.hfIn) : edit(data.hfIn.split('.')[0])
    if (data.hfEdge) return edit(data.hfEdge)
    let from = null
    if (data.hfOut) {
      const [id, port] = data.hfOut.split('.')
      from = { id, port }
    }
    link(from)
    const n = byId.get(data.hfNode)
    drag.current = { pointer: e.pointerId, x: e.clientX, y: e.clientY, v, n, from }
    const capture = n ? e.target.closest('[data-hf-node]') : el
    capture.setPointerCapture(e.pointerId)
  }
  function travel(e) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    const dx = e.clientX - d.x, dy = e.clientY - d.y
    if (!d.moved && Math.hypot(dx, dy) < 4) return
    d.moved = true
    if (d.pan) return setView(panView(d.v, dx, dy))
    if (d.from) {
      const r = root.current.getBoundingClientRect()
      link({ ...d.from, end: [(e.clientX - r.left - v.x) / v.z, (e.clientY - r.top - v.y) / v.z] })
    } else if (d.n) {
      d.pos = { id: d.n.id, x: Math.round(d.n.x + dx / d.v.z), y: Math.round(d.n.y + dy / d.v.z) }
      move(d.pos)
    } else setView(panView(d.v, dx, dy))
  }
  function finish(e) {
    const d = drag.current
    if (!d || d.pointer !== e.pointerId) return
    drag.current = null
    move(null)
    if (d.pan) { setPanning(false); stopPan(); return }
    if (e.type !== 'pointerup') return link(null)
    if (d.from) {
      const target = root.current.ownerDocument.elementFromPoint(e.clientX, e.clientY)?.closest('[data-hf-in]')
      if (target && root.current.contains(target)) connect(d.from, target.dataset.hfIn)
      else link(d.moved ? null : d.from)
    } else if (d.pos) {
      if (!view) setView(d.v)
      setGraph({ ...g, nodes: g.nodes.map(n => n.id === d.n.id ? { ...n, ...d.pos } : n) })
      onManualMove?.(d.n.id, d.pos)
    } else if (!d.moved) select(d.n?.id || '')
  }
  const edges = []
  function edge(key, [x,y], [u,w], target, active) {
    const span = vertical ? Math.max(26, Math.abs(w - y) * .46) : Math.max(32, Math.abs(u - x) * .46)
    const color = active ? 'var(--hf-accent)' : 'color-mix(in srgb,var(--hf-muted) 65%,var(--hf-line))'
    const path = vertical ? `M${x} ${y}C${x} ${y+span} ${u} ${w-span} ${u} ${w}` : `M${x} ${y}C${x+span} ${y} ${u-span} ${w} ${u} ${w}`
    edges.push(h('g', { key, fill: 'none', stroke: color },
      target && h('path', { d: path, stroke: 'transparent', strokeWidth: 15, 'data-hf-edge': target, style: { pointerEvents: 'stroke', cursor: 'pointer' } }),
      h('path', { d: path, strokeWidth: active ? 2.5 : 1.8, strokeDasharray: target ? undefined : '5 4' }),
      target && h('path', { d: vertical ? `M${u-4} ${w-17}l4 7 4-7` : `M${u-17} ${w-4}l7 4-7 4`, strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round' })))
  }
  for (const n of nodes) for (const [port, ref] of Object.entries(n.inputs || {})) {
    const [id, p] = ref.split('.'), source = byId.get(id)
    if (source) edge(n.id + '.' + port, at(source, p, false), at(n, port, true), n.id, sel === id || sel === n.id)
  }
  if (wire?.end && byId.has(wire.id)) edge('draft', at(byId.get(wire.id), wire.port, false), wire.end, null, true)
  const clip = { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }
  function card(n) {
    const tool = D.tools[n.tool], source = n.tool === 'source', type = Object.values(outputs(n)).join(' · ')
    const title = n.title || D.datasets[n.dataset]?.title || tool.title, ink = hfInk(n.tool, type)
    const state = status?.[n.id], color = ({ running: 'var(--hf-accent)', failed: 'var(--dsw-alias-state-error-primary)', ok: 'var(--dsw-alias-state-success-primary)', blocked: 'var(--dsw-alias-state-warn-primary)' })[state]
    const label = ({ running: t('运行中','Running'), failed: t('失败','Failed'), ok: t('完成','Done'), blocked: t('阻断','Blocked') })[state]
    function ports(input) {
      return Object.entries(input ? inputs(n) : outputs(n)).map(([p, typ]) => {
        const ref = n.id + '.' + p, selected = !input && wire?.id === n.id && wire.port === p
        const hint = (input ? t('输入 ', 'Input ') : t('输出 ', 'Output ')) + ref + ' · ' + typ
        const c = selected ? 'var(--hf-accent)' : input && !n.inputs?.[p] ? 'var(--dsw-alias-state-warn-primary)' : ink
        const point = at(n, p, input)
        return h('button', { key: (input ? 'i' : 'o') + p, type: 'button', title: hint, 'aria-label': hint,
          [input ? 'data-hf-in' : 'data-hf-out']: ref, className: 'hf-graph-port',
          onClick: e => { if (!e.detail) input ? (wire ? connect(wire, ref) : edit(n.id)) : link({ id: n.id, port: p }) },
          style: vertical
            ? { position: 'absolute', left: point[0] - n.x - 12, top: point[1] - n.y - 12, width: 24, minWidth: 0, height: 24, padding: 0, border: 0, background: 'transparent', display: 'grid', placeItems: 'center', cursor: 'crosshair' }
            : { position: 'absolute', top: point[1] - n.y - 12, [input ? 'left' : 'right']: -12, width: 24, minWidth: 0, height: 24, padding: 0, border: 0, background: 'transparent', display: 'grid', placeItems: 'center', cursor: 'crosshair' } },
        h('span', { style: { width: 11, height: 11, boxSizing: 'border-box', borderRadius: '50%', border: `2px solid ${c}`, background: input ? 'var(--hf-panel)' : c, boxShadow: selected ? `0 0 0 5px ${ink}33` : '0 0 0 2px var(--hf-panel)' } }))
      })
    }
    return h('div', { key: n.id, 'data-hf-node': n.id, title: title + ' · ' + n.id, onDoubleClick: e => { if (!e.target.closest('button')) edit(n.id) },
      style: { position: 'absolute', left: n.x, top: n.y, width: hfCardW, height: hfCardH, boxSizing: 'border-box', borderRadius: 13, background: 'var(--hf-panel)', color: 'var(--hf-text)',
        boxShadow: `0 0 0 ${sel === n.id ? 2 : 1}px ${sel === n.id ? 'var(--hf-accent)' : color || 'var(--dsw-alias-border-l2)'}, 0 4px 12px color-mix(in srgb,var(--hf-text) 6%,transparent)`,
        cursor: panning || moving?.id === n.id ? 'grabbing' : 'grab', zIndex: moving?.id === n.id ? 3 : sel === n.id ? 2 : 1 } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: 9, height: 64, padding: '0 12px' } },
        h(Glyph, { tool: n.tool, type }), h('div', { style: { minWidth: 0, flex: 1 } },
          h('div', { style: { ...clip, fontSize: 14, fontWeight: 650, lineHeight: '22px' } }, title),
          h('div', { style: { ...clip, fontSize: 11.5, color: 'var(--hf-muted)' } }, source ? t('输入文件', 'Input file') : tool.cat)),
        h('button', { type: 'button', 'data-hf-edit': true, title: t('节点设置', 'Node settings'), 'aria-label': t('编辑 ', 'Edit ') + title, onClick: () => edit(n.id), style: { background: 'transparent', color: 'var(--hf-muted)', padding: 0, border: 0, minWidth: 14, cursor: 'pointer', fontSize: 17 } }, '⋮')),
      h('div', { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, height: 29, borderTop: '1px solid var(--hf-line)', borderRadius:'0 0 13px 13px', background:`color-mix(in srgb,${ink} 8%,var(--hf-panel))`, padding: '0 13px', font: '12px ui-monospace,monospace', color: 'var(--hf-muted)' } },
        h('span', { style: clip }, n.id), h('span', { title:type,style: { ...clip, fontWeight:600, color: color || `color-mix(in srgb,${ink} 65%,var(--hf-text))` } }, label || type.split(' · ').map(k=>({table:'TSV',pairs:'TSV',text:'TXT',hits:'TSV'})[k]||k.toUpperCase()).join(' · '))), ports(true), ports(false))
  }
  return h('div', { ref: root, tabIndex: 0, role: 'region', 'aria-label': t('工作流画布', 'Workflow canvas'),
    onPointerDown: start, onPointerMove: travel, onPointerUp: finish, onPointerCancel: finish, onLostPointerCapture: finish,
    onKeyDown: e => {
      if (e.key === ' ' && !e.repeat) { e.preventDefault(); space.current = true; setSpaceHeld(true) }
      if (e.key === 'Escape') { drag.current = null; move(null); link(null); setPanning(false); stopPan(); space.current = false; setSpaceHeld(false); if (latest.current.panTool) latest.current.setPanTool(false) }
    },
    onKeyUp: e => { if (e.key === ' ') { e.preventDefault(); space.current = false; setSpaceHeld(false) } },
    onBlur: () => { space.current = false; setSpaceHeld(false) },
    style: { position: 'absolute', inset: 0, overflow: 'hidden', touchAction: 'none', userSelect: 'none', outline: 'none', cursor: wire ? 'crosshair' : panning ? 'grabbing' : 'grab', backgroundColor: 'var(--hf-bg)', backgroundImage: 'radial-gradient(var(--hf-line) 1px,transparent 1px)', backgroundSize: '20px 20px', backgroundPosition: `${v.x}px ${v.y}px` } },
    h('style', null, '.hf-graph-port:hover span,.hf-graph-port:focus-visible span{transform:scale(1.35)}'),
    h('div', { style: { position: 'absolute', top: 0, left: 0, transformOrigin: '0 0', transform: `translate(${v.x}px,${v.y}px) scale(${v.z})` } },
      h('svg', { width: 1, height: 1, style: { position: 'absolute', overflow: 'visible', pointerEvents: 'none' } }, edges), nodes.map(card)),
    (panTool || spaceHeld) && h('div', { className: 'hf-pan-hint', role: 'status' }, panTool ? t('移动整个工作流 · 按住拖动，Esc 退出', 'Move entire workflow · drag to pan, Esc to exit') : t('拖动平移画布 · 松开空格退出', 'Drag to pan · release Space to exit')),
    wire && h('div', { style: { position: 'absolute', top: 58, left: '50%', transform: 'translateX(-50%)', textAlign: 'center', pointerEvents: 'none', fontSize: 11, background: 'var(--hf-panel)', borderRadius: 9, padding: '7px 12px', color: 'var(--hf-muted)' } }, t('选择目标输入端口 · Esc 取消', 'Select an input · Esc to cancel')))
}
