/** @jest-environment node */
import { decodeText, isTextFile, languageOf, splitHtmlLines } from './textFile';

test('only files the server sends as plain text use the text viewer', () => {
  ['text/plain', 'application/json', 'application/octet-stream', 'image/svg+xml', 'text/html', '', undefined].forEach((t) => expect(isTextFile(t)).toBe(true));
  ['image/png', 'video/mp4', 'audio/mpeg', 'application/pdf', 'application/pdf; x=1'].forEach((t) => expect(isTextFile(t)).toBe(false));
});

test('language comes from the file name', () => {
  expect(languageOf('resume.tex').label).toBe('LaTeX');
  expect(languageOf('Dockerfile').id).toBe('dockerfile');
  expect(languageOf('.env.local').id).toBe('ini');
  expect(languageOf('App.JSX').id).toBe('javascript');
  expect(languageOf('notes.txt')).toEqual({ id: null, label: 'Text' });
  expect(languageOf('constructor')).toEqual({ id: null, label: 'Text' });
});

test('tags that span lines are closed and reopened', () => {
  expect(splitHtmlLines('<span class="a">x\ny</span>z\nw')).toEqual(['<span class="a">x</span>', '<span class="a">y</span>z', 'w']);
});

test('reads UTF-16 and drops a half character at the end', () => {
  expect(decodeText(new Uint8Array([0xff, 0xfe, 0x48, 0, 0x69, 0]).buffer)).toBe('Hi');
  expect(decodeText(new Uint8Array([0x48, 0xe0, 0xa4]).buffer)).toBe('H');
});
