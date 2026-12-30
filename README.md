# Portlane
An evidence-linked migration planner for legacy .NET projects targeting .NET 10. Built with C#, Roslyn, SQLite, and React.

## Try the sample
Open web/index.html in a browser for the bundled RetailDesk report. Open **Architecture**, select RetailDesk.Web, follow its reference to RetailDesk.Core and choose **View project plan**. Open F003 for the original file and line. Select **Show all tasks** to see the full plan. The sample report and plan were captured from a RetailDesk scan. Download the sample ZIP to test the scanner when the server is running.

## Run live scans
Install the .NET 10 SDK. From the repository root run:

    dotnet run --project server/Portlane.csproj --urls http://localhost:5100

Open http://localhost:5100, select Scan sample ZIP or upload web/RetailDesk.zip to inspect the .NET and frontend findings. The server stores findings, short excerpts, and validated plans in a local SQLite database. Upload and generation are separate actions. For local inference, install Ollama, run ollama pull qwen3.5:9b and start Ollama. Under Migration plan, select Generate migration plan.

For Groq:
    dotnet user-secrets set "AI:GroqApiKey" "YOUR_KEY" --project server
    AI__Provider=Groq ASPNETCORE_ENVIRONMENT=Development dotnet run --project server --urls http://localhost:5100

In PowerShell set $env:AI__Provider="Groq" and $env:ASPNETCORE_ENVIRONMENT="Development" before running dotnet. AI__Model overrides the model name. AI__OllamaUrl overrides the default local Ollama address. Hosted mode sends project roles and paths, task and evidence IDs, configuration key names and allowed migration checks. Source bodies and setting values stay on the server. Provider availability and quotas apply.

## Publish
Build the included Dockerfile and expose container port 8080. Configure Storage__Path on a writable persistent volume for durable reports. Supply model credentials through deployment secrets. Use a private deployment or access-controlled proxy for proprietary source. The unauthenticated single-workspace MVP uses unguessable report IDs and a shared API rate limit. A public portfolio can serve the web directory as an offline sample. Live scanning needs the .NET server.

## Analysis and validation
The scanner inspects C# syntax and project XML without executing the upload. Rules cover System.Web imports, session indexing, ConfigurationManager access, legacy target frameworks, package declarations, and session configuration. Syntactic findings require review, especially when an application defines similarly named symbols. XML excerpts for session configuration omit attributes.

The scanner associates findings with their nearest project and infers project roles from project metadata and source. The planner builds evidence-linked work items, then uses Groq or Ollama to order them and select verification checks. Displayed actions and citations come from the scanned task catalog. Run tests/project-plans.py against a local server to check console and MVC behavior with a mock provider. For migration guidance see https://learn.microsoft.com/aspnet/core/migration/fx-to-core/.

GitHub Actions publishes the .NET application and smoke-tests the React entry point and scanner on pushes and pull requests.

## Frontend migration findings
Upload the solution with its frontend source. Findings include an evidence location, a suggested change, a verification step and a documentation link. All four are available before generating an AI plan and in the JSON export.

Portlane reads JavaScript and TypeScript, HTML, Razor and Web Forms views, npm manifests and npm lockfiles, Bower, LibMan, NuGet declarations, versioned asset paths and recognizable jQuery or Bootstrap distribution banners. It compares exact versions within the nearest npm package or .NET project. A range is a declaration to verify. Multiple versions in one scope warrant checking which scripts and styles actually load together.

The server checks the public npm stable tags for jQuery and Bootstrap up to once every six hours. The finding identifies the reference version and its source. A reviewed release baseline works offline. Set `Frontend__Offline=true` for deterministic offline scans.

Usage rules cover selected jQuery event and utility calls, JavaScript substr candidates and common Bootstrap 5 markup changes. These static checks cannot resolve every alias, template expression or runtime plugin. Dependency directories are excluded. Vendor assets supply version evidence where recognizable. Existing ZIP, source and finding limits apply. A browser run of affected pages remains part of verifying an upgrade.

## Frontend dependencies
React and ReactDOM 18.3.1 (MIT) and HTM 3.1.1 (Apache-2.0) are bundled under web/vendor. The frontend runs without an npm install or runtime CDN.

## Reviewing and comparing scans

Coverage lists each archive file with a reason for its status. Limited files include vendor assets checked for version metadata and C# files with syntax errors. Oversized files and entries beyond the source budget appear as skipped. Unreadable files remain visible. Archive and finding count limits still apply.

Findings have impact, confidence and a rationale. In Dependencies, follow literal Razor layouts, partials, script or style bundles, local assets and scoped package references. MVC view-start conventions and unresolved targets are labeled. Dynamic references, multi-step bundle registration and runtime loading require manual inspection.

Upload a baseline, choose **Compare revised ZIP** and keep the same internal folder structure. Comparison uses rule evidence, project, file and a hash of the original source line. The page tracks the current comparison until refresh. Missing or incompletely scanned files yield unverified findings. Export the report to retain the comparison.

**Explain and preview fix** sends one finding's rule, location, approved replacement fragment, verification guidance and relationship labels to the configured provider. Portlane shows the provider's explanation and assumptions alongside a rule-backed fragment for supported edits. With insufficient edit evidence it requests more context. With an unavailable provider it displays rule guidance. The preview leaves uploaded code untouched.

## Prioritising a revision

Open the bundled sample, then select **High priority** to focus on findings with both high impact and high confidence. **Needs review** shows uncertain evidence. Changing groups resets the text and category filters. After comparing two ZIPs, open **Changes** to review the breakdown and download a Markdown summary for a pull request.

The same comparison works offline with two JSON exports or two JSON responses from `POST /api/scans`. Preserve the same folder layout and use the same dependency catalogue for both scans.

```sh
node scripts/compare.cjs before.json after.json > review.md
node scripts/compare.cjs before.json after.json --fail-on-new-high > review.md
node tests/compare.cjs
```

The second command returns exit code 1 for new high-priority findings. Both commands return 2 for input errors and otherwise return 0. An unmatched finding in a partially analysed file is unverified, even when both scans have the same coverage limitation. Check unverified rows manually before accepting a migration.

The Markdown includes file paths and rule titles. It omits source excerpts, configuration values and provider responses. Review filenames before sharing. Keep the input JSON private because it may include source code.

## Planning by project

**Architecture** shows who uses a project and which other projects it depends on. The project with the most distinct callers opens first. Follow a neighbouring project, inspect the reference line or open a project plan. The sample shows three callers of RetailDesk.Core. **Dependencies** covers file, bundle, asset and package usage.

Portlane reads literal `ProjectReference Include` declarations directly from .csproj XML. It normalizes relative paths and matches exact archive paths. It never invokes MSBuild. The first wave contains projects without matched prerequisites outside their own circular group. Each later wave follows the latest wave it needs. Circular groups need manual review. Unresolved, dynamic and conditional references do not set the order. The graph reports truncation above 2,000 references. Check scan coverage, casing, imported targets, conditional builds and runtime dependencies before relying on the result.

`POST /api/scans` returns `scan.architecture` and a separate `draft` without calling a model. **Generate migration plan** asks the configured provider to choose checks and order tasks within a wave. The server restores missing tasks, keeps verified prerequisites first, and leaves unassigned work at the end. You can switch between both orders. If generation fails the rule-based draft stays available.

**Adjust effort assumptions** sets low and high person-hours per task and per additional cited finding. The four defaults are illustrative and editable. They are not historical measurements. For example, the bundled plan has 39 tasks and 56 cited findings. The lower bound starts at 39 × 1 + 17 × 0.25 = 43.25 person-hours. Review scope gaps and calibrate the inputs with your own data. The estimate applies only to the visible tasks. **Export report** includes the complete selected plan, project graph and whole-scan assumptions and totals. Invalid inputs produce a null estimate. Settings reset on the next scan or refresh.

Run `node tests/roadmap.cjs` for calculations and sample mapping. With Chrome and `playwright-core@1.57.0` installed, `node tests/roadmap-browser.cjs` exercises the offline report at 390 and 1,280 pixels. Set `SITE` only for a disposable local .NET service without a configured model to also test provider failure.
