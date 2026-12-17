import test from 'node:test'
import assert from 'node:assert/strict'
import { parseBulkSamples } from './samples.ts'

test('parses Codeforces Input/Output blocks', () => {
  const raw = `Input\n3\n1 2 3\nOutput\n6\nInput\n2\n4 5\nOutput\n9\n`
  assert.deepEqual(parseBulkSamples(raw), [
    { input: '3\n1 2 3\n', expected: '6\n' },
    { input: '2\n4 5\n', expected: '9\n' },
  ])
})

test('parses numbered AtCoder-style Sample Input / Sample Output headers with CRLF', () => {
  const raw = 'Sample Input 1\r\n2 3\r\nSample Output 1\r\n5\r\n\r\nSample Input 2\r\n10 20\r\nSample Output 2\r\n30\r\n'
  assert.deepEqual(parseBulkSamples(raw), [
    { input: '2 3\n', expected: '5\n' },
    { input: '10 20\n', expected: '30\n' },
  ])
})

test('preserves leading blank lines and leading spaces inside sample data', () => {
  const raw = `Input\n\n  hello\nOutput\n  world\n`
  assert.deepEqual(parseBulkSamples(raw), [
    { input: '\n  hello\n', expected: '  world\n' },
  ])
})

test('keeps input even when trailing Output header is missing and ignores unheaded noise', () => {
  assert.deepEqual(parseBulkSamples('just random text'), [])
  assert.deepEqual(parseBulkSamples('Input\n42\n'), [{ input: '42\n', expected: '' }])
})
