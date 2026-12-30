const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {initialRates, effortRange, indexProjects, planRows} = require('../web/roadmap.js');
const [scan, plan] = vm.runInNewContext(fs.readFileSync('web/sample.js','utf8') + '\n[example,examplePlan]');
const graph = indexProjects(scan);
const rows = planRows(scan,plan);
assert.equal(graph.rows.length,4);
assert.equal(graph.start.kind,'Library');
assert.equal(graph.start.callers.size,3);
assert.equal(graph.review.length,0);
assert.equal(rows[0].stage.wave,1);
assert.equal(rows.length,39);
assert.equal(rows.flatMap(row => row.findings).length,56);
assert.equal(rows.filter(row => row.project === graph.start.path).length,1);
assert.equal(rows.filter(row => !row.project).length,19);
assert.deepEqual(effortRange(rows,initialRates), {
  tasks:39, extraFindings:17, minHours:43.25, maxHours:134, hoursPerTask:[1,3], hoursPerExtraFinding:[0.25,1],
});
const settings = {...initialRates, taskLow:'2', taskHigh:2, extraLow:'0', extraHigh:'0'};
assert.equal(effortRange(rows, settings).maxHours,78);
assert.equal(effortRange([], settings).maxHours,0);
for (const change of [{taskLow:''},{taskLow:0},{extraHigh:0},{taskLow:3.25},{extraLow:-1},
                       {extraHigh:Infinity},{taskHigh:241},{taskLow:0.26}]) {
  assert.equal(effortRange(rows,{...initialRates,...change}),null);
}
const project = graph.start.path, edge = scan.architecture.references[0];
const mixed = indexProjects({...scan,architecture:{
  ...scan.architecture, references:[edge,edge,{...edge,status:'Conditional'},
    {...edge,status:'Unresolved',to:'missing.csproj'}], truncated:true,
}});
assert.equal(mixed.nodes.get(project).callers.size,1);
assert.equal(mixed.review.length,2);
assert.ok(mixed.truncated);
assert.equal(indexProjects({findings:[]}).start,null);
console.log('Project navigation, sample plan coverage and effort calculations passed.');
