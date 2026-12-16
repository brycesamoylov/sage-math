# Sage Cells · MTH 204 Study Workspace

A browser-based linear algebra worksheet for Grand Valley State University’s MTH 204. The worksheet opens with nine blank cells, traditional SageMathCell editors, and an Evaluate button for each cell. The Study Tools menu opens the optional local study features.

## Run locally

Use Node.js 22.13 or newer and npm.

```bash
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173/). Enter `A = matrix(QQ, [[1, 2], [3, 4]])` in the first cell and evaluate it. Evaluate `A.rref()` in the second cell to reuse `A` from the shared session. Evaluate only sends code when you ask it to run. The configured SageMathCell service receives the code and provides the actual computation, interactive objects, graphics, and mathematical display. It may present its own terms on first use. [SageMathCell embedding guide](https://github.com/sagemath/sagecell/blob/master/doc/embedding.rst)

Worksheet code, preferences, shortcut bindings, favorites, recently used templates, custom templates, and up to 15 recent snapshots are saved in this browser. The live kernel and its variables and output are temporary. Reloading, replacing the worksheet, or a server disconnect may require evaluating the definition cells again. From **Study Tools → Worksheet files & history**, export or load JSON or `.sage` code, save a snapshot, or restore one. JSON preserves cell boundaries even when code includes `# %%` comments. Sage code files use `# %%` on a line by itself between cells and can also be run as a single Sage script.

## Study Tools

- **Show editor suggestions** opens the same practice dropdown as **Ctrl+Space** in the Sage editor. On a new line, try `basis`, then `basis null` to narrow the list, or `span R3`, `free variables`, and `det k`. The menu shows the method, matching worksheet variables, known matrix sizes, and conditions. Choose an item with the mouse, Enter, or Tab to replace the keyword and reveal a short practice note in the editor. Evaluate when you are ready.
- **Find templates** searches 59 examples across matrix operations, systems, vector spaces, transformations, determinants, eigenvalues, and applications. Filter by category, favorites, or recently used templates. The preview shows inputs and the selected Sage code. It can reuse worksheet definitions such as `B = matrix(QQ, …)` or `b = vector(QQ, …)`. Otherwise it supplies editable sample inputs for complete templates.
- **Paste a matrix** accepts spaces, tabs, commas, nested lists, and Sage-style bracketed rows. Use `|` in each row to mark augmented columns. Integers, fractions, and decimal strings are emitted over `QQ` for exact arithmetic. Symbolic entries use `SR`; names such as `k`, `t`, and `lambda` produce declarations. Use explicit multiplication such as `2*k`. Commas let you include spaces within symbolic entries, such as `k + 1, 2`. Select a vector, row matrix, or column matrix when a flat list is ambiguous.
- **Study help** recognizes natural-language instructions using local rules. It shows inputs, a method, an editable template, and output interpretation for each match. It also includes 15 worked concept entries and a numeric RREF interpreter. The latter can treat the last column as the right-hand side. Guidance under an evaluated cell is separate from SageMath’s output.
- **Settings & shortcuts** toggles suggestions while typing, output guidance, and standard Sage mode. Turn off **Enable study tools** to use Sage’s native editing and completion with evaluation, file tools, and local saving. New worksheets show study suggestions while typing. Previously saved preferences are kept.

### Keyboard shortcuts

| Default key | Action |
| --- | --- |
| Ctrl+Enter | Evaluate the current editor. This binding is always available. |
| Shift+Enter | Evaluate the current editor. |
| Ctrl+Space | Open study suggestions for the current editor. |
| Ctrl+K | Find templates. |
| Ctrl+Shift+M | Open matrix input. |
| Ctrl+Shift+H | Open study help. |
| ↑ / ↓ | Move through suggestions or the focused template list. |
| Tab or Enter | Accept the highlighted suggestion while its menu is open. |
| Escape | Close the suggestions or the open dialog. |

Use **Ctrl+Space** for fragments that can also be valid Sage syntax, including `Ax=b`, `Ax=0`, and `B.eig`. Regular Sage Tab completion remains available when the study dropdown is closed. Press Escape to leave the typed fragment as it was.

If several variables are compatible, the menu shows alternative bindings. Type a variable name to narrow them, as in `basis B`, `eigenvalues B`, or `belongs b`. When a required operand is missing, the code includes a `TODO` comment. Define that operand or replace its name in the snippet before evaluating. The autocomplete templates preserve the existing definitions and supply no example matrix entries.

Set custom bindings under **Settings & shortcuts**. The browser or operating system can reserve combinations such as Ctrl+K or Ctrl+Space. Use the menu or change the binding if the key is intercepted. CodeMirror provides its own editing features, including F11 for full screen. [SageMathCell editor source](https://github.com/sagemath/sagecell/blob/master/js/editor.js)

### Add a custom template

1. Open **Study Tools → Custom templates**. Enter a name and the Sage code. Add a category, comma-separated keywords and synonyms, and an optional quick command.
2. For a reusable matrix input, write `show({{A}}.rref())` in the code and provide this input definition. Input `type` can be `matrix`, `vector`, `scalar`, `symbolic`, or `unknown`.

   ```json
   [
     {
       "name": "A",
       "type": "matrix",
       "description": "Enter the coefficient matrix by rows.",
       "example": "matrix(QQ, [[1, 2], [3, 4]])"
     }
   ]
   ```

3. Add a short method explanation and output interpretation. Related templates are referenced by ID, such as `rref, null-space`. Save the template. You can edit it in the same panel and find it in the template search. If your snippet already specifies all its own variables, leave the input array as `[]`.

For a shared course deployment, add editor completions to `src/data/editor-suggestions.json`, the separate full examples to `src/data/*-templates.json`, and concept entries to `src/data/mathematical-relationships.json`. Editor entry fields include keywords, a title, method, result interpretation, conditions, typed inputs, and code. Input placeholders such as `{{A}}` bind to worksheet variables. Use `square`, `matches`, and `sizeOf` on inputs to filter known incompatible shapes. List helper names in `locals` to avoid reusing names from the worksheet. An optional `templateId` associates the completion with a full example. Omit `code` to reuse that example’s Sage snippet with the editor’s explicitly bound inputs. Template data uses `id`, `name`, `description`, `category`, `keywords`, `synonyms`, `code`, optional `command`, `inputs`, `explanation`, `interpretation`, and `related`. The renderer replaces named placeholders and supplies example inputs when it cannot find a matching worksheet definition.

## Build and deploy

```bash
npm run build
npm run preview
```

Publish `dist/` as a static site with any static host. The Vite base is `./`, which supports serving the build under a subdirectory. Serve the site over HTTP or HTTPS rather than opening `index.html` with a `file:` URL. The deployed frontend needs browser access to the SageMathCell server and the assets it loads, including MathJax. There is no application backend or API key to configure. To point at a different SageMathCell deployment, build with:

```bash
VITE_SAGECELL_URL=https://your-sagecell-host.example npm run build
```

Use an HTTPS SageMathCell endpoint for an HTTPS deployment. The service needs the official embed script and its corresponding kernel routes. [SageMathCell repository and server setup](https://github.com/sagemath/sagecell)

## Tests

```bash
npm test
npx playwright install chromium
npm run test:browser
npm run test:live
```

- Unit tests exercise order-independent editor matching, notation, shape filtering, exact replacement ranges, and registry bindings, alongside ranked template search, matrix input, RREF interpretation, shortcuts, and file persistence.
- Browser tests verify the worksheet UI, keyboard flows, acceptance before insertion, template management, responsive layout, local saving, import/export, standard mode, and behavior when the embed service is unreachable.
- The live suite uses the official CodeMirror menu, checks linked cells and plotting, and executes the editor registry and the 59 full examples in Sage. Edge cases include inconsistent and underdetermined systems, rectangular and zero matrices, repeated eigenvalues, defective matrices, diagonalization over different fields, and row-stochastic chains with multiple stationary distributions. A browser running the live suite must be able to reach the public service. If it prompts for terms, review them in the browser before enabling `SAGE_ACCEPT_TERMS=1` for automated acceptance.

## Integration and licensing

The reference page is a small HTML worksheet using the public `embedded_sagecell.js` script, nine worksheet mounts, and a single `linked: true` call. SageMathCell supplies the reference page’s editor CSS and JavaScript behavior. This workspace renders its own page and uses the documented `linked: true` and `linkKey` options to put individually mounted and newly added cells into the same kernel. [Reference worksheet](https://understandinglinearalgebra.org/sage/sage.html) · [Embed options](https://github.com/sagemath/sagecell/blob/master/doc/embedding.rst)

The official SageMathCell script, CodeMirror, and math display assets are loaded by the upstream widget. Those assets remain on the upstream service. Most SageMathCell repository files carry a modified BSD license, and bundled dependencies have their own notices. If you redistribute the upstream assets on a dedicated server, follow the license notices for the files you ship. The original service retains its own terms. [Upstream license](https://github.com/sagemath/sagecell/blob/master/LICENSE.txt) · [About SageMathCell](https://sagecell.sagemath.org/static/about.html)

## Known limits

- The hosted service controls availability, idle time, memory, execution time, and supported display capabilities. The page keeps editing and saving during a load failure and reports a stalled kernel connection. Evaluations run one at a time while the shared kernel is in use.
- The saved worksheet contains code rather than server variables or generated output. Snapshot history and template preferences are tied to the browser profile and site origin. JSON export is the portable worksheet backup. Browser storage quotas apply.
- Static variable detection reads worksheet code rather than querying the live kernel. It recognizes common top-level assignments, symbolic declarations, and literal dimensions. Dimensions built dynamically or names created inside a function can be unknown. The dropdown lists compatible choices when their shape is known and states requirements for uncertain shapes. Evaluate dependent definitions before running the inserted snippet.
- Editor recognition covers standalone course terms and short mathematical fragments. An explicit completion request is required where a fragment can be read as Sage syntax. Problem recognition covers introductory patterns and aliases. When a phrase suggests multiple operations, the interface displays the alternatives. The RREF guide analyzes numeric RREF with at most one appended right-hand-side column. Typeset output can be interpreted manually by pasting a numeric representation.
- The examples specify their working fields. Rank and solution classification assume a field, and statements about infinitely many solutions use an infinite field. Exact diagonalization depends on the chosen field. Numerical SVD uses `RDF`. [SageMath matrix reference](https://doc.sagemath.org/html/en/reference/matrices/sage/matrix/matrix2.html)

## Future improvements

- Add course-specific example sets and a searchable list of Sage’s built-in commands alongside the local terms.
- Add a dedicated SageMathCell service if the course needs predictable availability or longer kernel sessions.
- Extend instruction recognition with an optional provider that returns the same structured template shape used by the renderer, after validating it with `validateTemplate`. A provider can be introduced behind a server endpoint or a locally configured connector. The frontend has no credentials, and SageMathCell remains the computation engine. Keep provider results editable and require explicit insertion and evaluation. AI integration is off by default.
