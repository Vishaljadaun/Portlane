// Shared by the static workspace and scripts/compare.cjs. No provider calls.
function isPriority(finding) {
  return finding.assessment?.impact === 'High' && finding.assessment?.confidence === 'High';
}

function compareScans(before, after) {
  const coverage = report => new Map((report.coverage || []).map(file => [file.path, file.status]));
  const past = coverage(before);
  const now = coverage(after);
  const baselinePaths = new Set(before.findings.map(f => f.path));
  const key = f => JSON.stringify([f.project || '', f.path, f.category, f.title, f.subject || '', f.excerpt.trim()]);
  const current = after.findings.map(finding => ({ finding, used: false }));
  const groups = new Map();
  for (const item of current) {
    const k = key(item.finding);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(item);
  }

  const rows = [];
  const unmatched = [];
  function match(old, exact) {
    const candidates = (groups.get(key(old)) || []).filter(item => !item.used);
    const found = exact
      ? candidates.find(item => item.finding.context === old.context)
      : candidates.length === 1 ? candidates[0] : null;
    if (!found) return false;
    found.used = true;
    rows.push({status:'Still present', finding:found.finding, previous:old});
    return true;
  }
  // Resolve exact matches first so a moved occurrence cannot steal another's match.
  for (const old of before.findings) if (!match(old,true)) unmatched.push(old);
  for (const old of unmatched) {
    if (match(old,false)) continue;
    const state = now.get(old.path);
    const missingPeer = old.title.startsWith('Multiple ') && before.findings.some(f =>
      f.title === old.title && f.project === old.project && now.get(f.path) !== 'Analyzed' &&
      !after.findings.some(n => n.path === f.path));
    const resolved = state === 'Analyzed' && !missingPeer;
    rows.push({status:resolved ? 'Resolved' : 'Unverified', finding:old,
      reason:resolved ? 'The file was checked and the previous finding is absent.' :
        missingPeer ? 'A related dependency file could not be fully checked.' : 'Current file coverage: '+(state || 'absent from ZIP')+'.'});
  }
  for (const {finding, used} of current) {
    if (used) continue;
    const previous = past.get(finding.path);
    const incomplete = previous !== undefined ? previous !== 'Analyzed' : baselinePaths.has(finding.path);
    const currentState = now.get(finding.path);
    const partial = currentState !== 'Analyzed';
    if (incomplete || partial) {
      rows.push({status:'Unverified', finding, reason:incomplete
        ? 'The baseline did not fully cover this file.'
        : 'Current file coverage: '+(currentState || 'unknown')+'.'});
    } else {
      rows.push({status:'New',finding});
    }
  }
  return rows;
}

function summariseChanges(rows) {
  const result = {New:0, 'Still present':0, Resolved:0, Unverified:0, priority:0};
  for (const row of rows) {
    result[row.status]++;
    if (row.status === 'New' && isPriority(row.finding)) result.priority++;
  }
  return result;
}

// Markdown is intended for a pull request. Keep source excerpts and provider responses out.
function changeMarkdown({before, after, rows}) {
  const summary = summariseChanges(rows);
  const clean = value => String(value).replace(/[\r\n\t]+/g,' ')
    .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;')
    .replace(/[\\|*_\x60[\]{}()!#~]/g,'\\$&').replace(/@/g,'&#64;');
  const output = [
    '## Portlane migration review', '',
    clean(before)+' → '+clean(after), '',
    '| New | Still present | Resolved | Unverified |',
    '| ---: | ---: | ---: | ---: |',
    '| '+[summary.New, summary['Still present'], summary.Resolved, summary.Unverified].join(' | ')+' |', '',
    '**New findings with high impact and high confidence** · '+summary.priority, '',
  ];
  if (summary.Unverified) output.push('Check scan coverage before treating missing evidence as a fix.', '');
  for (const status of ['New','Unverified','Resolved','Still present']) {
    if (!summary[status]) continue;
    output.push('### '+status+' ('+summary[status]+')', '');
    for (const row of rows.filter(r => r.status===status).sort((a,b)=>Number(isPriority(b.finding))-Number(isPriority(a.finding)))) {
      const f = row.finding;
      output.push('- '+(isPriority(f) ? '**High priority** · ' : '')+clean(f.title)+' · '+clean(f.path)+' L'+f.line+
        (status === 'Unverified' ? ' · '+clean(row.reason) : ''));
    }
    output.push('');
  }
  return output.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {compareScans, changeMarkdown, summariseChanges, isPriority};
}

function CoverageView({files}) {
  const [filter, set] = React.useState('All');
  const totals = ['Analyzed','Limited','Skipped','Unreadable'];
  const frontendFiles = files.filter(f=>['Analyzed','Limited'].includes(f.status) &&
    /(?:\.(?:[cm]?js|jsx|ts|tsx|css|html?|cshtml|razor|aspx|ascx|master)|(?:package(?:-lock)?|libman|bower)\.json)$/i.test(f.path)).length;
  const visible = files.filter(f => filter==='All' || filter===f.status);
  return html`<section className="report-panel"><h2>Scan coverage</h2><p>${frontendFiles} frontend files checked, including asset metadata.</p><div className="pills">${['All',...totals].map(s=>html`<button key=${s} aria-pressed=${filter===s} onClick=${()=>set(s)}>${s} · ${s==='All'?files.length:files.filter(f=>f.status===s).length}</button>`)}</div>
    <div className="report-scroll">${visible.map(f=>html`<div className="report-line" key=${f.path}><b>${f.path}</b><span>${f.status} · ${f.reason}</span></div>`)}${!visible.length && html`<p>No files in this group.</p>`}</div></section>`;
}

function UsageView({map}) {
  const [query, set] = React.useState('');
  const edges=map.edges.filter(e=>[e.from,e.to,e.relation].join(' ').toLowerCase().includes(query.toLowerCase()));
  return html`<section className="report-panel"><h2>Dependency usage</h2><p>Select a source or target to follow its references.</p>
    <input aria-label="Search dependency usage" placeholder="Find a view, bundle or package" value=${query} onInput=${e=>set(e.target.value)}/>
    ${query && html`<button onClick=${()=>set('')}>Show all</button>`}${map.truncated && html`<p>The dependency map reached its 2,000-reference limit.</p>`}
    <div className="report-scroll">${edges.map((e,i)=>html`<div key=${i} className="report-line"><button className="path-btn" onClick=${()=>set(e.from)}>${e.from}</button>
      <span>${e.line?'Line '+e.line+' · ':''}${e.relation} · ${e.confidence}</span><button className="path-btn" onClick=${()=>set(e.to)}>${e.to}</button></div>`)}
    ${!edges.length && html`<p>No matching dependency references.</p>`}</div></section>`;
}

function downloadChanges(comparison) {
  const url = URL.createObjectURL(new Blob([changeMarkdown(comparison)], {type:'text/markdown;charset=utf-8'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'portlane-changes.md';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url),1000);
}

function ChangesView({comparison, inspect}) {
  const [filter,set]=React.useState('All');
  if (!comparison) return html`<section className="report-panel"><h2>Compare scans</h2><p>Choose <b>Compare revised ZIP</b> and upload the same project with the same folder structure.</p></section>`;
  const {rows, before, after} = comparison;
  const counts = summariseChanges(rows);
  const statuses = ['New','Still present','Resolved','Unverified'];
  const shown = rows.filter(row => filter === 'All' || (filter === 'Priority'
    ? row.status === 'New' && isPriority(row.finding) : row.status === filter));
  return html`<section className="report-panel">
    <div className="change-title"><div><p className="eyebrow">REVISION REVIEW</p>
      <h2>Scan changes</h2><p>${before} → ${after}</p></div>
      <button className="download-md" onClick=${()=>downloadChanges(comparison)}>Download Markdown ↓</button></div>
    <div className="change-bar" aria-hidden="true">${statuses.map((status,i)=>counts[status]>0 && html`<i key=${status} style=${{flex:counts[status],background:['#be522f','#516e83','#087467','#be8e20'][i]}}/>`)}</div>
    <div className="pills">
      ${['All',...statuses].map(s=>html`<button key=${s} aria-pressed=${s===filter} onClick=${()=>set(s)}>${s} · ${s==='All'?rows.length:counts[s]}</button>`)}
      ${counts.priority>0 && html`<button aria-pressed=${filter==='Priority'} onClick=${()=>set('Priority')}>New high priority · ${counts.priority}</button>`}
    </div>
    <p className="change-hint">High priority requires high impact and high confidence. ${counts.Unverified>0?'Check coverage before treating missing evidence as a fix.':''}</p>
    <div className="report-scroll">${shown.map((r,i)=>html`<div className="report-line" key=${i}><b>${r.status} · ${r.finding.title}</b>
      <span>${r.finding.path} · L${r.finding.line}${isPriority(r.finding)?' · High priority':''}</span>${r.reason && html`<span>${r.reason}</span>`}
      ${['New','Still present'].includes(r.status) && html`<button className="path-btn" onClick=${()=>inspect(r.finding)}>Open finding</button>`}</div>`)}
      ${!shown.length && html`<p>No findings in this group.</p>`}
    </div></section>`;
}
