using System.Xml;
using System.Xml.Linq;

record ProjectReference(string From, int Line, string? To, string Status);
record ProjectStage(string Path, int Wave, int? Cycle);
record ProjectGraph(ProjectStage[] Stages, List<ProjectReference> References, bool Truncated);

// Read declarations only. No MSBuild evaluation, imports, filesystem access or project execution.
sealed class ProjectGraphBuilder
{
    const int MaxReferences = 2000;
    readonly List<ProjectReference> references = [];
    bool truncated;

    public void Inspect(string path, XDocument document)
    {
        foreach (var item in document.Descendants().Where(el => el.Name.LocalName == "ProjectReference"))
        {
            if (references.Count >= MaxReferences) { truncated = true; break; }
            if (item.Attribute("Include") is not {} include) continue;
            var conditional = item.AncestorsAndSelf().Any(x =>
                x.Attribute("Condition") != null || x.Name.LocalName is "Choose" or "Target");
            var (target, status) = Target(path, include.Value.Trim());
            references.Add(new(path, ((IXmlLineInfo)item).LineNumber, target,
                conditional && target != null ? "Conditional" : status));
        }
    }

    static (string?, string) Target(string project, string include)
    {
        if (include.Length is 0 or > 512 || include.IndexOfAny(['$', '@', '%', '*', '?', ';']) >= 0)
            return (null, "Dynamic");
        var source = include.Replace('\\', '/');
        if (source.StartsWith('/') || source.Contains(':')) return (null, "Outside archive");
        var parts = project.Split('/').SkipLast(1).ToList();
        foreach (var part in source.Split('/', StringSplitOptions.RemoveEmptyEntries))
        {
            if (part == ".") continue;
            if (part != "..") { parts.Add(part); continue; }
            if (parts.Count == 0) return (null, "Outside archive");
            parts.RemoveAt(parts.Count - 1);
        }
        return (string.Join("/", parts), "Matched");
    }

    public ProjectGraph Build(List<ProjectInfo> projects)
    {
        var graph = projects.ToDictionary(p => p.Path, _ => new HashSet<string>(), StringComparer.Ordinal);
        for (int i = 0; i < references.Count; i++)
        {
            var edge = references[i];
            if (edge.To == null) continue;
            if (!graph.ContainsKey(edge.To))
                references[i] = edge with {Status = "Unresolved"};
            else if (edge.Status == "Matched")
                graph[edge.From].Add(edge.To);
        }

        // Tarjan visits prerequisites first. Collapse each cycle into one review group so
        // downstream projects still get a meaningful wave without inventing an internal order.
        var index = new Dictionary<string, int>();
        var low = new Dictionary<string, int>();
        var stack = new Stack<string>();
        var active = new HashSet<string>();
        var stages = new Dictionary<string, ProjectStage>();
        int cycle = 0;
        void Visit(string path)
        {
            low[path] = index[path] = index.Count;
            stack.Push(path);
            active.Add(path);
            foreach (var target in graph[path])
            {
                if (!index.ContainsKey(target))
                {
                    Visit(target);
                    low[path] = Math.Min(low[path], low[target]);
                }
                else if (active.Contains(target))
                    low[path] = Math.Min(low[path], index[target]);
            }
            if (low[path] != index[path]) return;
            var members = new List<string>();
            string popped;
            do
            {
                popped = stack.Pop();
                active.Remove(popped);
                members.Add(popped);
            } while (popped != path);

            int wave = 1;
            foreach (var member in members)
                foreach (var target in graph[member])
                    if (stages.TryGetValue(target, out var earlier))
                        wave = Math.Max(wave, earlier.Wave + 1);
            int? group = members.Count > 1 || graph[path].Contains(path) ? ++cycle : null;
            foreach (var member in members) stages.Add(member, new(member, wave, group));
        }
        foreach (var project in projects)
            if (!index.ContainsKey(project.Path)) Visit(project.Path);
        return new(stages.Values.OrderBy(s => s.Wave).ThenBy(s => s.Path, StringComparer.Ordinal).ToArray(),
            references, truncated);
    }
}
