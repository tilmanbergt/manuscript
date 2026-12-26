import {forgetChoices, keepChoice, keptChoices} from '../../src/actions/reviewChoices';

describe('reviewChoices', () => {
  it('keeps what a later choice leaves out: an edge nudge keeps "Looks right"', () => {
    keepChoice('/a.note', '1|pen|pe', {confirmed: true});
    keepChoice('/a.note', '1|pen|pe', {shift: [2]});
    expect(keptChoices('/a.note').get('1|pen|pe')).toEqual({confirmed: true, shift: [2]});
  });

  it('forgets the choices of applied pages only', () => {
    keepChoice('/b.note', '0|pen|x', {confirmed: true});
    keepChoice('/b.note', '3|pen|y', {confirmed: true});
    forgetChoices('/b.note', [0]);
    expect([...keptChoices('/b.note').keys()]).toEqual(['3|pen|y']);
  });
});
