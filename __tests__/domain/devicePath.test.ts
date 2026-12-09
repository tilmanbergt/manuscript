import {fileName, folderOf, joinPath, shownFolder, withoutExtension} from '../../src/domain/devicePath';

describe('devicePath', () => {
  it('names the last segment of a file or folder path', () => {
    expect(fileName('/storage/emulated/0/INBOX/Essay.txt')).toBe('Essay.txt');
    expect(fileName('/storage/emulated/0/Document/Essays/')).toBe('Essays');
    expect(fileName('Essay.txt')).toBe('Essay.txt');
    expect(fileName('')).toBe('');
    expect(fileName('/')).toBe('/');
  });

  it('gives the folder, or "" when there is none', () => {
    expect(folderOf('/storage/emulated/0/INBOX/Essay.txt')).toBe('/storage/emulated/0/INBOX');
    expect(folderOf('Essay.txt')).toBe('');
    expect(folderOf('/Essay.txt')).toBe('');
    expect(folderOf('')).toBe('');
  });

  it('joins with single slashes', () => {
    expect(joinPath('/storage/emulated/0/INBOX', 'Essay.txt')).toBe('/storage/emulated/0/INBOX/Essay.txt');
    expect(joinPath('/storage/emulated/0/INBOX/', '/Essay.txt')).toBe('/storage/emulated/0/INBOX/Essay.txt');
    expect(joinPath('/plugin', 'pen-edits', '', 'a.json')).toBe('/plugin/pen-edits/a.json');
    expect(joinPath('a', 'b')).toBe('a/b');
  });

  it('takes off an extension', () => {
    expect(withoutExtension('Essay.txt')).toBe('Essay');
    expect(withoutExtension('Essay.v2.txt')).toBe('Essay.v2');
    expect(withoutExtension('Essay')).toBe('Essay');
    expect(withoutExtension('.hidden')).toBe('.hidden');
    expect(withoutExtension('Essay.TXT', '.txt')).toBe('Essay');
    expect(withoutExtension('Essay.md', '.txt')).toBe('Essay.md');
    expect(withoutExtension('Morning.note', '.note')).toBe('Morning');
  });

  it('shows a folder without the device root', () => {
    expect(shownFolder('/storage/emulated/0/Document/Essays')).toBe('Document/Essays');
    expect(shownFolder('/sdcard/Essays')).toBe('/sdcard/Essays');
  });
});
