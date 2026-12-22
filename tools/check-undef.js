// Fails on any identifier no scope declares: a ReferenceError waiting for that line to run (renderer scripts share one scope per page).
// Run with: node --expose-internals tools/check-undef.js  (uses the parser Node ships, so no dependency).
const fs = require('fs'), path = require('path')
const acorn = require('internal/deps/acorn/acorn/dist/acorn')
const root = path.join(__dirname, '..')
let problems = 0
const parse = (code) => acorn.parse(code, { ecmaVersion: 'latest', sourceType: 'script', locations: true, allowHashBang: true })

function patternNames (p, out) {
  if (!p) return
  if (p.type === 'Identifier') out.push(p.name)
  else if (p.type === 'ObjectPattern') p.properties.forEach(q => patternNames(q.type === 'RestElement' ? q.argument : q.value, out))
  else if (p.type === 'ArrayPattern') p.elements.forEach(e => patternNames(e, out))
  else if (p.type === 'AssignmentPattern') patternNames(p.left, out)
  else if (p.type === 'RestElement') patternNames(p.argument, out)
}
function analyze (ast) {
  const free = []
  const isFn = n => /Function/.test(n.type)
  function hoist (body, scope) {   // var + function declarations of a function/program body
    const walk = (n) => {
      if (!n || typeof n.type !== 'string') return
      if (n.type === 'FunctionDeclaration') { scope.add(n.id.name); return }
      if (isFn(n)) return
      if (n.type === 'VariableDeclaration' && n.kind === 'var') n.declarations.forEach(d => { const o = []; patternNames(d.id, o); o.forEach(x => scope.add(x)) })
      for (const k in n) { const v = n[k]; if (Array.isArray(v)) v.forEach(walk); else if (v && typeof v.type === 'string') walk(v) }
    }
    body.forEach(walk)
  }
  const lexical = (stmts, scope) => stmts.forEach(s => {
    if (!s) return
    if (s.type === 'VariableDeclaration' && s.kind !== 'var') s.declarations.forEach(d => { const o = []; patternNames(d.id, o); o.forEach(x => scope.add(x)) })
    else if ((s.type === 'ClassDeclaration' || s.type === 'FunctionDeclaration') && s.id) scope.add(s.id.name)
  })
  function visit (n, scopes) {
    if (!n || typeof n.type !== 'string') return
    switch (n.type) {
      case 'Program': { const s = new Set(); hoist(n.body, s); lexical(n.body, s); n.body.forEach(c => visit(c, [...scopes, s])); return }
      case 'FunctionDeclaration': case 'FunctionExpression': case 'ArrowFunctionExpression': {
        const s = new Set(['arguments']); if (n.id) s.add(n.id.name)
        n.params.forEach(p => { const o = []; patternNames(p, o); o.forEach(x => s.add(x)) })
        const sc = [...scopes, s]
        n.params.forEach(p => visitPattern(p, sc))
        if (n.body.type === 'BlockStatement') { hoist(n.body.body, s); lexical(n.body.body, s); n.body.body.forEach(c => visit(c, sc)) } else visit(n.body, sc)
        return
      }
      case 'BlockStatement': case 'StaticBlock': { const s = new Set(); lexical(n.body, s); n.body.forEach(c => visit(c, [...scopes, s])); return }
      case 'SwitchStatement': { const s = new Set(); n.cases.forEach(c => lexical(c.consequent, s)); visit(n.discriminant, scopes); n.cases.forEach(c => { visit(c.test, [...scopes, s]); c.consequent.forEach(x => visit(x, [...scopes, s])) }); return }
      case 'ForStatement': case 'ForInStatement': case 'ForOfStatement': { const s = new Set(); const decl = n.init || n.left; if (decl && decl.type === 'VariableDeclaration') lexical([decl], s); for (const k of ['init', 'left', 'test', 'update', 'right', 'body']) visit(n[k], [...scopes, s]); return }
      case 'CatchClause': { const s = new Set(); const o = []; patternNames(n.param, o); o.forEach(x => s.add(x)); visit(n.body, [...scopes, s]); return }
      case 'ClassExpression': case 'ClassDeclaration': { const s = new Set(n.id ? [n.id.name] : []); visit(n.superClass, scopes); visit(n.body, [...scopes, s]); return }
      case 'Identifier': if (!scopes.some(s => s.has(n.name))) free.push(n); return
      case 'MemberExpression': visit(n.object, scopes); if (n.computed) visit(n.property, scopes); return
      case 'Property': case 'MethodDefinition': case 'PropertyDefinition': if (n.computed) visit(n.key, scopes); visit(n.value, scopes); return
      case 'LabeledStatement': visit(n.body, scopes); return
      case 'BreakStatement': case 'ContinueStatement': case 'MetaProperty': return
      case 'UnaryExpression': if (n.operator === 'typeof' && n.argument.type === 'Identifier') return; visit(n.argument, scopes); return
      case 'VariableDeclarator': visitPattern(n.id, scopes); visit(n.init, scopes); return
    }
    for (const k in n) { const v = n[k]; if (Array.isArray(v)) v.forEach(c => visit(c, scopes)); else if (v && typeof v.type === 'string') visit(v, scopes) }
  }
  function visitPattern (p, scopes) { if (!p) return; if (p.type === 'AssignmentPattern') { visit(p.right, scopes); visitPattern(p.left, scopes) } else if (p.type === 'ObjectPattern') p.properties.forEach(q => { if (q.computed) visit(q.key, scopes); visitPattern(q.value || q.argument, scopes) }); else if (p.type === 'ArrayPattern') p.elements.forEach(e => visitPattern(e, scopes)) }
  visit(ast, [])
  return free
}

const nodeGlobals = new Set([...Object.getOwnPropertyNames(globalThis), 'require', 'module', 'exports', '__dirname', '__filename', 'undefined', 'fetch', 'AbortSignal', 'structuredClone', 'setImmediate', 'performance', 'crypto'])
const browser = new Set('window document navigator location localStorage sessionStorage requestAnimationFrame cancelAnimationFrame getComputedStyle matchMedia alert confirm Image Audio AudioContext MutationObserver ResizeObserver IntersectionObserver CustomEvent Event KeyboardEvent MouseEvent HTMLElement HTMLInputElement HTMLSelectElement HTMLTextAreaElement HTMLButtonElement Element Node NodeFilter DOMParser CSS FileReader Blob innerWidth innerHeight scrollTo addEventListener removeEventListener devicePixelRatio history screen self Worker WebGL2RenderingContext WebGLRenderingContext OffscreenCanvas Path2D ImageData ClipboardItem getSelection print open close focus blur postMessage DOMRect FontFace speechSynthesis visualViewport scrollY scrollX XMLSerializer'.split(' '))
const report = (f, list) => { if (list.length) problems++, console.log('✖ undeclared in ' + f + ': ' + [...new Map(list.map(n => [n.name, n.name + ':' + n.loc.start.line])).values()].join(' ')) }

// node side
const libFiles = []
const walk = (d, out) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else if (p.endsWith('.js')) out.push(p) } }
walk(path.join(root, 'lib'), libFiles)
for (const f of [path.join(root, 'main.js'), path.join(root, 'preload.js'), path.join(root, 'preload-overlay.js'), ...libFiles]) {
  const code = fs.readFileSync(f, 'utf8')
  const umd = /typeof module|typeof window|globalThis|root\./.test(code)
  report(path.relative(root, f), analyze(parse(code)).filter(n => !nodeGlobals.has(n.name) && !(umd && browser.has(n.name))))
}
// renderer: every page's scripts share one global scope
for (const page of fs.readdirSync(root).filter(f => f.endsWith('.html') && !f.startsWith('design'))) {
  const html = fs.readFileSync(path.join(root, page), 'utf8')
  const parts = []
  for (const m of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = /\bsrc=["']([^"']+)["']/.exec(m[1])
    if (src) { if (!/^https?:/.test(src[1])) { try { parts.push({ name: src[1], code: fs.readFileSync(path.join(root, src[1]), 'utf8') }) } catch { console.log(page + ': missing script ' + src[1]) } } }
    else if (m[2].trim()) parts.push({ name: page + ' inline', code: m[2] })
  }
  const globals = new Set(['api', 'module', 'exports', 'require'])
  const asts = parts.map(p => { try { return { ...p, ast: parse(p.code) } } catch (e) { console.log(p.name + ': ' + e.message); return null } }).filter(Boolean)
  for (const p of asts) {
    for (const st of p.ast.body) { if (st.type === 'FunctionDeclaration' || st.type === 'ClassDeclaration') globals.add(st.id.name); if (st.type === 'VariableDeclaration') st.declarations.forEach(d => { const o = []; patternNames(d.id, o); o.forEach(x => globals.add(x)) }) }
    for (const m of p.code.matchAll(/(?:window|root|globalThis|self|scope|g|global|w)\.([A-Za-z_$][\w$]*)\s*=(?!=)/g)) globals.add(m[1])
  }
  for (const p of asts) report(page + ' > ' + p.name, analyze(p.ast).filter(n => !globals.has(n.name) && !browser.has(n.name) && !nodeGlobals.has(n.name)))
}
if (problems) process.exit(1)
console.log('✔ no undeclared identifiers')
