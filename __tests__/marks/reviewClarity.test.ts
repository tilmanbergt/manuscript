// The Review says in plain words what happens (technical-design-review-clarity.md): the words a
// change touches, the reasons and unsure notes without internal terms, and To decide's actions
// in groups.
import * as fs from 'fs';
import * as path from 'path';
import {decideActionGroups, type DecideOffer} from '../../src/domain/marks/decideActions';
import {changeOutline} from '../../src/domain/marks/kinds/common';
import * as reasons from '../../src/domain/marks/reasons';
import {SPLIT_SIGN} from '../../src/domain/paragraphMarks';

describe('the words a change touches (§1)', () => {
  const text = 'the big red car';
  it('widens a change inside a word to that word', () => {
    expect(changeOutline(text, 5, 6, '')).toEqual({before: 'big', after: 'bg'});
  });

  it('takes the word on each side of whole words', () => {
    expect(changeOutline(text, 4, 7, 'small')).toEqual({before: 'the big red', after: 'the small red'});
  });

  it('shows the words on each side of a gap or of whole words', () => {
    expect(changeOutline(text, 7, 7, ' very')).toEqual({before: 'big red', after: 'big very red'});
    expect(changeOutline(text, 3, 7, '')).toEqual({before: 'the big red', after: 'the red'});
    expect(changeOutline(text, 7, 8, SPLIT_SIGN)).toEqual({before: 'big red', after: 'big ¶ red'});
    expect(changeOutline(text, 0, 0, 'Oh, ')).toEqual({before: 'the', after: 'Oh, the'});
  });
});

/** Every string literal in a reason or an unsure note of the marks, and the catalogue's own. */
function reasonTexts(): string[] {
  const root = path.join(__dirname, '../../src/domain');
  const files = [
    ...fs.readdirSync(path.join(root, 'marks'), {recursive: true}).map(name => path.join(root, 'marks', String(name))),
    path.join(root, 'punctText.ts'),
    path.join(root, 'swapText.ts'),
  ].filter(file => file.endsWith('.ts'));
  const texts: string[] = [];
  for (const file of files) {
    for (const line of fs.readFileSync(file, 'utf8').split('\n')) {
      if (/^\s*(\*|\/\/|\/\*)/.test(line)) {
        continue;
      }
      if (/(reason|uncertain)\w*\s*[:=]/i.test(line) || file.endsWith('reasons.ts')) {
        texts.push(...(line.match(/'[^']*'|"[^"]*"|`[^`]*`/g) ?? []));
      }
    }
  }
  return texts;
}

describe('reasons in plain words (§3)', () => {
  it('keeps internal terms out of every reason and unsure note', () => {
    const internal = /\bmarker\b|rendered|main-layer|\blayer\b|classify|preview|textbox \$\{|numInPage/i;
    const found = reasonTexts().filter(text => internal.test(text));
    expect(found).toEqual([]);
  });

  it('says what to do with text beside or over a paragraph, without textbox numbers', () => {
    expect(reasons.textBesideParagraph('Text 3')).toBe('Text 3 is beside a paragraph, not between two: put it above or below, or select its mark.');
    expect(reasons.strikeTooLong(120)).toContain('120 words');
  });
});

describe("To decide's actions in groups (§4)", () => {
  const offer = (extra: Partial<DecideOffer>): DecideOffer => ({
    kind: 'placeOpen',
    canHere: false,
    canAdjust: false,
    canPlaceHere: false,
    canIgnore: false,
    canDrop: true,
    ...extra,
  });

  it('groups text without a mark: put it in the text, keep it beside, drop', () => {
    expect(decideActionGroups(offer({kind: 'noMark'}))).toEqual([
      {caption: 'Put it in the text', actions: ['insertHere', 'selectMark']},
      {caption: 'Keep it beside the text', actions: ['comment', 'image']},
      {caption: null, actions: ['drop']},
    ]);
  });

  it('offers Pick a mark first when the page has a mark for the text (pick-mark §1)', () => {
    expect(decideActionGroups(offer({kind: 'noMark', canPick: true}))[0]).toEqual({
      caption: 'Put it in the text',
      actions: ['pickMark', 'insertHere', 'selectMark'],
    });
    expect(decideActionGroups(offer({kind: 'placeOpen', canPick: true}))[0].actions).not.toContain('pickMark');
  });

  it('shows no captions when there is one way forward', () => {
    expect(decideActionGroups(offer({canHere: true, canAdjust: true, canPlaceHere: true}))).toEqual([
      {caption: null, actions: ['here', 'adjust', 'insertHere']},
      {caption: null, actions: ['drop']},
    ]);
    expect(decideActionGroups(offer({kind: 'noParagraph'}))).toEqual([
      {caption: null, actions: ['paragraphAbove', 'paragraphBelow']},
      {caption: null, actions: ['drop']},
    ]);
  });

  it('lets unclear strokes be ignored or removed', () => {
    expect(decideActionGroups(offer({kind: 'unclear', canHere: true, canIgnore: true}))).toEqual([
      {caption: null, actions: ['here']},
      {caption: null, actions: ['ignore', 'removeStrokes']},
    ]);
    expect(decideActionGroups(offer({kind: 'unclear', canDrop: false}))).toEqual([]);
  });
});
