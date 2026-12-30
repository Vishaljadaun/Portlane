const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const compare = vm.runInNewContext(fs.readFileSync('web/review.js','utf8')+'\ncompareScans');
const finding = (path,context,line) => ({project:'Shop.csproj',path,title:'Legacy jQuery size()',excerpt:'size()',category:'jQuery',context,line});
const before = {findings:[finding('A.js','abc',4),finding('A.js','def',8),finding('B.js','g',3),finding('C.js','h',3),finding('D.js','i',1)]};
const after = {findings:[finding('A.js','def',12),finding('E.js','new',1)],coverage:['A.js','B.js','C.js','E.js'].map(path=>({path,status:path==='C.js'?'Unreadable':'Analyzed'}))};
const changes = compare(before,after);
assert.equal(changes.filter(c=>c.status==='Resolved').length,2);
assert.equal(changes.find(c=>c.status==='Still present').previous.context,'def');
assert.equal(changes.filter(c=>c.status==='Unverified').length,2);
assert.equal(changes.filter(c=>c.status==='New').length,1);

const {summariseChanges, changeMarkdown} = require('../web/review.js');
const {spawnSync} = require('node:child_process');
const os = require('node:os');
const path = require('node:path');
const high = {...finding('Order.cs','new',8), assessment:{impact:'High', confidence:'High'}};
const report = (findings,status='Analyzed') => ({
  project:'Shop', findings, coverage:[{path:high.path, status}]
});
const orig = report([]);
const changed = report([high]);
for (const state of ['Skipped','Limited','Unreadable']) {
  // Unchanged incomplete coverage is not evidence of a regression.
  for (const [left, right] of [[report([], state),report([high],state)],[orig, report([high],state)],[report([],state), changed]]) {
    const rows = compare(left,right);
    assert.equal(rows[0].status,'Unverified');
    assert.equal(summariseChanges(rows).priority,0);
  }
}
assert.equal(summariseChanges(compare(changed,changed)).priority,0);
assert.equal(summariseChanges(compare(orig,report([{...high,assessment:{impact:'High',confidence:'Medium'}}]))).priority,0);
const md = changeMarkdown({before:'@name <img> | a', after:'revision',rows:compare(orig,changed)});
assert.ok(md.includes('Order.cs L8'));
assert.ok(!md.includes('<img>') && !md.includes('@name') && !md.includes(high.excerpt));
const folder = fs.mkdtempSync(path.join(os.tmpdir(),'portlane-'));
try {
  function cli(left, right, args=[]) {
    const files = [left,right].map((scan,i)=>{
      const file = path.join(folder,i+'.json');
      fs.writeFileSync(file,typeof scan==='string'?scan:JSON.stringify(scan));
      return file;
    });
    return spawnSync(process.execPath,['scripts/compare.cjs',...files,...args],{encoding:'utf8'});
  }
  const gate = ['--fail-on-new-high'];
  assert.equal(cli(orig, changed).status,0);
  const result = cli(orig,{scan:{...changed,name:'Revision'}},gate);
  assert.equal(result.status,1);
  assert.ok(result.stdout.includes('Shop → Revision'));
  assert.equal(cli(changed,changed,gate).status,0);
  assert.equal(cli(orig,report([high],'Limited'),gate).status,0);
  assert.equal(cli(orig,{project:'incomplete',findings:[]},gate).status,2);
  assert.equal(cli(orig,report([{...high, line:0}]),gate).status,2);
  const malformed = cli(orig,'sensitive-source');
  assert.equal(malformed.status,2);
  assert.ok(!malformed.stderr.includes('sensitive-source'));
} finally {
  fs.rmSync(folder,{recursive:true,force:true});
}
