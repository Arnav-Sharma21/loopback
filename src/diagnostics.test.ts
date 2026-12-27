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

test('ignores C/C++ errors originating in headers such as <vector>', () => {
  const err = [
    'In file included from main.cpp:1:',
    '/opt/include/c++/v1/vector:99:5: error: invalid element type',
    'main.cpp:4:10: error: no matching member function for call to push_back',
  ].join('\n')
  assert.deepEqual(parseCompileErrors('cpp', err), [
    { line: 4, col: 10, severity: 'error', message: 'no matching member function for call to push_back' },
  ])
})

test('parses javac errors', () => {
  const err = `Main.java:4: error: ';' expected\n        System.out.println(a)\n                             ^\n1 error`
  assert.deepEqual(parseCompileErrors('java', err), [
    { line: 4, severity: 'error', message: "';' expected" },
  ])
})

test('parses Python SyntaxError and runtime tracebacks without stdlib frames', () => {
  const syntax = `  File "main.py", line 2\n    def f(:\n          ^\nSyntaxError: invalid syntax\n`
  assert.deepEqual(parseCompileErrors('python', syntax), [
    { line: 2, col: 7, severity: 'error', message: 'SyntaxError: invalid syntax' },
  ])

  const runtime = [
    'Traceback (most recent call last):',
    '  File "main.py", line 3, in <module>',
    '    json.loads("hi")',
    '  File "/lib/python312.zip/json/__init__.py", line 346, in loads',
    '    return _default_decoder.decode(s)',
    '  File "/lib/python312.zip/json/decoder.py", line 337, in decode',
    '    obj, end = self.raw_decode(s, idx=_w(s, 0).end())',
    'json.decoder.JSONDecodeError: Expecting value: line 1 column 1 (char 0)',
  ].join('\n')
  assert.deepEqual(parseCompileErrors('python', runtime), [
    { line: 3, col: undefined, severity: 'error', message: 'json.decoder.JSONDecodeError: Expecting value: line 1 column 1 (char 0)' },
  ])
})

test('parses Sucrase TypeScript errors with 1-based line:col', () => {
  const err = `main.ts: Unexpected token (3:7)`
  assert.deepEqual(parseCompileErrors('ts', err), [
    { line: 3, col: 7, severity: 'error', message: 'Unexpected token' },
  ])
})

test('parses Go yaegi errors with /main.go, _.go, and bare line:col formats', () => {
  assert.deepEqual(parseCompileErrors('go', '/main.go:4:2: undefined: undefinedThing'), [
    { line: 4, col: 2, severity: 'error', message: 'undefined: undefinedThing' },
  ])
  assert.deepEqual(parseCompileErrors('go', '_.go:2:14: expected \';\', found x'), [
    { line: 2, col: 14, severity: 'error', message: "expected ';', found x" },
  ])
  assert.deepEqual(parseCompileErrors('go', '3:15: undefined: x'), [
    { line: 3, col: 15, severity: 'error', message: 'undefined: x' },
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
