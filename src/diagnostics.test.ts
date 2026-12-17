import test from 'node:test'
import assert from 'node:assert/strict'
import { parseCompileErrors } from './diagnostics.ts'

test('parses clang C/C++ errors with line and column', () => {
  const err = `main.cpp:5:12: error: use of undeclared identifier 'x'\n    return x;\n           ^\n1 error generated.`
  assert.deepEqual(parseCompileErrors('cpp', err), [
    { line: 5, col: 12, severity: 'error', message: "use of undeclared identifier 'x'" },
  ])
  const cErr = `main.c:2:5: warning: unused variable 'k'\nmain.c:3:12: error: use of undeclared identifier 'y'`
  assert.deepEqual(parseCompileErrors('c', cErr), [
    { line: 2, col: 5, severity: 'warning', message: "unused variable 'k'" },
    { line: 3, col: 12, severity: 'error', message: "use of undeclared identifier 'y'" },
  ])
})

test('parses javac errors', () => {
  const err = `Main.java:4: error: ';' expected\n        System.out.println(a)\n                             ^\n1 error`
  assert.deepEqual(parseCompileErrors('java', err), [
    { line: 4, severity: 'error', message: "';' expected" },
  ])
})

test('parses Python SyntaxError tracebacks', () => {
  const err = `  File "main.py", line 2\n    def f(:\n          ^\nSyntaxError: invalid syntax\n`
  const res = parseCompileErrors('python', err)
  assert.equal(res.length, 1)
  assert.equal(res[0].line, 2)
  assert.equal(res[0].severity, 'error')
  assert.match(res[0].message, /SyntaxError: invalid syntax/)
})

test('parses Sucrase TypeScript errors with line:col', () => {
  const err = `main.ts: Unexpected token (3:7)`
  assert.deepEqual(parseCompileErrors('ts', err), [
    { line: 3, col: 8, severity: 'error', message: 'Unexpected token' },
  ])
})

test('parses Go yaegi errors', () => {
  const err = `/main.go:4:2: undefined: undefinedThing`
  assert.deepEqual(parseCompileErrors('go', err), [
    { line: 4, col: 2, severity: 'error', message: 'undefined: undefinedThing' },
  ])
})

test('parses Ruby syntax errors', () => {
  const err = `/main.rb:3: syntax error, unexpected end-of-input`
  assert.deepEqual(parseCompileErrors('ruby', err), [
    { line: 3, severity: 'error', message: 'syntax error, unexpected end-of-input' },
  ])
})

test('parses PHP parse errors', () => {
  const err = `Parse error: syntax error, unexpected token ";" in /main.php on line 2`
  assert.deepEqual(parseCompileErrors('php', err), [
    { line: 2, severity: 'error', message: 'syntax error, unexpected token ";"' },
  ])
})

test('returns empty list when no location matches (e.g. V8 bare SyntaxError)', () => {
  assert.deepEqual(parseCompileErrors('js', 'SyntaxError: Unexpected token \'{\''), [])
})
