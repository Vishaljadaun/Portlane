// Shared between the React workspace and the Node tests. Never evaluate project files.
const initialRates = Object.freeze({taskLow: 1, taskHigh: 3, extraLow: 0.25, extraHigh: 1});

function effortRange(phases, inputs) {
  const values = Object.keys(initialRates).map(k => inputs[k]);
  if (!values.every(v => (typeof v === 'number' || (typeof v === 'string' && v.trim())) &&
        Number.isInteger(Number(v) * 4) && Number(v) >= 0 && Number(v) <= 240)) return null;
  const [taskLow, taskHigh, extraLow, extraHigh] = values.map(Number);
  if (!taskLow || taskHigh < taskLow || extraHigh < extraLow) return null;
  const extraFindings = phases.reduce((n,p) => n + Math.max(0, p.evidence.length - 1), 0);
  return {
    tasks: phases.length, extraFindings,
    minHours: phases.length * taskLow + extraFindings * extraLow,
    maxHours: phases.length * taskHigh + extraFindings * extraHigh,
    hoursPerTask: [taskLow, taskHigh], hoursPerExtraFinding: [extraLow, extraHigh],
  };
}

function indexProjects(scan) {
  const byPath = new Map((scan.projects || []).map(p => [p.path, p]));
  const rows = (scan.architecture?.stages || []).map(stage => ({
    ...byPath.get(stage.path), ...stage, findings: [], needs: new Map(), callers: new Map(),
  }));
  const nodes = new Map(rows.map(node => [node.path, node]));
  const review = [];
  for (const f of scan.findings) nodes.get(f.project)?.findings.push(f);
  for (const ref of scan.architecture?.references || []) {
    const from = nodes.get(ref.from), to = nodes.get(ref.to);
    if (ref.status !== 'Matched' || !from || !to) { review.push(ref); continue; }
    if (from.needs.has(ref.to)) continue;
    from.needs.set(ref.to, ref.line);
    to.callers.set(ref.from, ref.line);
  }
  const start = rows.reduce((best, node) => !best || node.callers.size > best.callers.size ? node : best, null);
  const cycles = new Map();
  for (const node of rows) if (node.cycle != null) {
    if (!cycles.has(node.cycle)) cycles.set(node.cycle, []);
    cycles.get(node.cycle).push(node.path);
  }
  return {nodes, rows, review, cycles, start, truncated: !!scan.architecture?.truncated};
}

function planRows(scan, plan) {
  const findings = new Map(scan.findings.map(f => [f.id, f]));
  const stages = new Map((scan.architecture?.stages || []).map(s => [s.path, s]));
  return (plan?.phases || []).map((phase, index) => {
    const evidence = phase.evidence.map(id => findings.get(id)).filter(Boolean);
    const project = evidence[0]?.project || '';
    return {...phase, index, findings: evidence, project, stage: stages.get(project)};
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {effortRange, initialRates, indexProjects, planRows};
}

function ReferenceWarnings({graph}) {
  if (!(graph.review.length || graph.cycles.size || graph.truncated)) return null;
  return html`<div className="graph-alert">
    ${graph.truncated && html`<strong>Only the first 2,000 references were captured. Check the order manually.</strong>`}
    ${graph.cycles.size > 0 && html`<p>Review circular dependencies together before starting work.</p>`}
    ${[...graph.cycles].map(([id, paths]) => html`<p key=${id}><b>Cycle ${id}</b> · ${paths.join(' · ')}</p>`)}
    ${graph.review.length > 0 && html`<details>
      <summary>${graph.review.length} references excluded from the order</summary>
      <div className="report-scroll">${graph.review.map((ref, i) => html`<div key=${i} className="report-line">
        <b>${ref.status}${ref.to && ' · '+ref.to}</b><span>${ref.from} · L${ref.line}</span>
      </div>`)}</div>
    </details>`}
  </div>`;
}

function projectName(path) { return path.split('/').pop().replace(/\.csproj$/i,''); }

function ArchitectureView({graph, selected, pick, openPlan, inspect}) {
  const {rows, nodes, start} = graph;
  const current = nodes.get(selected) || start;
  if (!current) return html`<section className="report-panel"><h2>Project map</h2>
    <p>No readable C# project files were found. Include the .csproj files in the ZIP or check scan coverage.</p></section>`;

  function column(title, links, source, empty) {
    return html`<div className="map-column">
      <h3>${title} <span>${links.size}</span></h3>
      ${!links.size && html`<p>${empty}</p>`}
      <div className="map-links">${[...links].map(([path, line]) => {
        const node = nodes.get(path);
        return html`<button key=${path} onClick=${()=>pick(path)} className="map-link" title=${path}>
          <small>Wave ${node.wave}${node.cycle ? ' · Cycle '+node.cycle : ''}</small>
          <b>${projectName(path)}</b>
          <span>${node.kind} · ${node.findings.length} findings</span>
          <small>${source ? 'Reference here' : 'Selected file'} · L${line}</small>
        </button>`;
      })}</div>
    </div>`;
  }

  return html`<section className="report-panel roadmap">
    <div className="change-title">
      <div><p className="eyebrow">.NET ARCHITECTURE</p><h2>Project map</h2></div>
      <label>Explore a project
        <select value=${current.path} onChange=${e=>pick(e.target.value)}>
          ${rows.map(node=>html`<option key=${node.path} value=${node.path}>Wave ${node.wave} · ${node.path}</option>`)}
        </select>
      </label>
    </div>
    <p className="change-hint">Arrows point to dependencies. Select a neighbour to trace its references.
      Wave 1 comes first. Only matched, unconditional project references set the order.</p>
    <${ReferenceWarnings} graph=${graph}/>
    <div className="map-canvas">
      ${column('Used by', current.callers, true, 'No callers found')}
      <span aria-hidden="true" className="map-arrow">${current.callers.size ? '→' : ''}</span>
      <div className="map-focus" aria-live="polite">
        <small>WAVE ${current.wave}${current.cycle ? ' · CYCLE '+current.cycle : ''}</small>
        <h3>${projectName(current.path)}</h3>
        <p>${current.kind}</p>
        <p>${current.findings.length} findings · ${current.findings.filter(isPriority).length} high priority</p>
        <button className="primary" onClick=${()=>openPlan(current.path)}>View project plan</button>
      </div>
      <span aria-hidden="true" className="map-arrow">${current.needs.size ? '→' : ''}</span>
      ${column('Depends on', current.needs, false, 'No prerequisites found')}
    </div>
    <p className="file">${current.path}</p>
    <h3>Source evidence</h3>
    ${current.findings.map(f=>html`<button key=${f.id} className="chip" title=${f.title} onClick=${()=>inspect(f)}>${f.id}</button>`)}
    ${!current.findings.length && html`<p>No findings matched this project.</p>`}
    <p className="change-hint">The map reads .csproj declarations. Build conditions, imported targets and runtime calls need a separate review.</p>
  </section>`;
}

function EffortPanel({phases, rates, changeRates}) {
  const range = effortRange(phases, rates);
  function input(key, label) {
    return html`<label>${label}
      <input type="number" inputMode="decimal" min=${key.startsWith('task') ? 0.25 : 0} max="240"
        step="0.25" value=${rates[key]} onInput=${e=>changeRates({...rates, [key]: e.target.value})}/>
    </label>`;
  }
  return html`<div className="effort">
    <div className="effort-line">
      <div><p className="eyebrow">ILLUSTRATIVE EFFORT</p>
        <strong aria-live="polite">${range ? range.minHours+'–'+range.maxHours+' person-hours' : 'Check your assumptions'}</strong>
        ${range && html`<p>${range.tasks} tasks × ${range.hoursPerTask.join('–')} h
          + ${range.extraFindings} additional findings × ${range.hoursPerExtraFinding.join('–')} h</p>`}
      </div>
      <p className="effort-note">Planning example only. Calibrate against completed work. Excludes undiscovered work, release coordination and time waiting for approvals.</p>
    </div>
    <details>
      <summary>Adjust effort assumptions</summary>
      <p>Allow time for the change and its checks. The first finding is included in each task.
        Use quarter-hour steps up to 240 hours. Changes apply to the entire scan.</p>
      <div className="assumptions">
        ${input('taskLow','Task minimum (h)')}${input('taskHigh','Task maximum (h)')}
        ${input('extraLow','Extra finding minimum (h)')}${input('extraHigh','Extra finding maximum (h)')}
        <button className="path-btn" onClick=${()=>changeRates(initialRates)}>Reset defaults</button>
      </div>
    </details>
    ${!range && html`<p role="alert">Check all four values. Task time must be positive and each maximum must cover its minimum. Export will omit the estimate.</p>`}
  </div>`;
}

function PlanView({scan, graph, plan, source, scope, filter, rates, changeRates, inspect,
    canGenerate, generate, busy, provider, switchOrder, showMap, error}) {
  const items = planRows(scan, plan);
  const visible = items.filter(p => scope === '*' || p.project === scope);
  const unassigned = items.some(p => !p.project);
  return html`<section className="plan roadmap">
    <div className="change-title">
      <div><p className="eyebrow">${source}</p><h2>Migration plan</h2></div>
      ${graph.rows.length > 0 && html`<label>Plan scope
        <select value=${scope} onChange=${e=>filter(e.target.value)}>
          <option value="*">All projects and files</option>
          ${graph.rows.map(n=>html`<option key=${n.path} value=${n.path}>Wave ${n.wave} · ${n.path}</option>`)}
          ${unassigned && html`<option value="">Files without a project</option>`}
        </select>
      </label>`}
    </div>
    <p className="change-hint">Complete earlier waves first. Review unassigned files separately. The JSON export always includes the full scan and its plan.</p>
    <${ReferenceWarnings} graph=${graph}/>
    ${canGenerate && html`<div className="ai-choice">
      <button className="download-md" disabled=${!!busy} onClick=${generate}>${busy === 'Generating plan…' ? 'Generating…' : 'Generate migration plan'}</button>
      <span>${provider?.provider || 'The configured AI provider'} can order tasks within each wave and select checks.
        It receives project roles and paths, evidence IDs, tasks and checks, including any configuration key names.</span>
    </div>`}
    ${error && html`<p role="alert" className="notice">${error} ${plan && 'Your draft remains available.'}</p>`}
    ${switchOrder && html`<button className="path-btn" onClick=${switchOrder}>${source==='Rule-based draft'?'Show AI plan':'Show rule-based draft'}</button>`}
    ${scope !== '*' && html`<p>
      <button className="path-btn" onClick=${()=>filter('*')}>Show all tasks</button>
      ${scope && html`<span> · <button className="path-btn" onClick=${()=>showMap(scope)}>Back to project map</button></span>`}
    </p>`}
    ${visible.length ? html`<${EffortPanel} phases=${visible} rates=${rates} changeRates=${changeRates}/>` : html`<p>${plan ? 'No migration tasks for this selection.' : 'Generate a plan to see tasks and checks.'}</p>`}
    ${visible.map(p => {
      const estimate = effortRange([p],rates);
      return html`<article key=${p.evidence.join(',')}>
        <div className="task-meta">
          <p className="eyebrow">${p.stage ? 'WAVE '+p.stage.wave : 'UNASSIGNED'} · TASK ${p.index+1}${p.stage?.cycle ? ' · CYCLE '+p.stage.cycle : ''}</p>
          ${estimate && html`<b>${estimate.minHours}–${estimate.maxHours} h</b>`}
        </div>
        <h3>${p.title}</h3>
        <p>${p.action}</p><p><b>Verify</b> · ${p.test}</p>
        ${p.findings.map(f=>html`<button className="chip" key=${f.id} title=${f.path+' · L'+f.line} onClick=${()=>inspect(f)}>${f.id}</button>`)}
      </article>`;
    })}
  </section>`;
}
