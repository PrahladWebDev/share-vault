import { getExtension, getFileType } from './fileType';

test('reads the extension from a file name', () => {
  expect(getExtension('report.final.PDF')).toBe('pdf');
  expect(getExtension('.env')).toBe('env');
  expect(getExtension('README')).toBe('');
  expect(getExtension('v1.2 final copy')).toBe('');
  expect(getExtension(undefined)).toBe('');
});

test('prefers the extension over a generic mime type', () => {
  expect(getFileType('resume.tex', 'application/octet-stream')).toMatchObject({ group: 'code', label: 'TEX' });
  expect(getFileType('backup.rar', '')).toMatchObject({ group: 'archive', label: 'RAR' });
});

test('falls back to the mime type, then to a plain file', () => {
  expect(getFileType('photo', 'image/png')).toMatchObject({ group: 'image', label: 'IMAGE' });
  expect(getFileType('data.xyz', 'application/octet-stream')).toMatchObject({ group: 'file', label: 'XYZ' });
  expect(getFileType(undefined, undefined)).toMatchObject({ group: 'file', label: 'FILE' });
});
