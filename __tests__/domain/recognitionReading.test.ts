import {readingToStore} from '../../src/domain/recognitionReading';

describe('readingToStore', () => {
  it('stores nothing for a cancelled recognition, so the tag keeps waiting', () => {
    expect(readingToStore({text: '', error: '118: cancelled', ms: 900, cancelled: true})).toBeNull();
  });

  it('stores a failure with the host error', () => {
    expect(readingToStore({text: '', error: '117: Recognition failed', ms: 400, cancelled: false})).toEqual({
      status: 'failed',
      text: '',
      error: '117: Recognition failed',
      ms: 400,
    });
  });

  it("keeps the recognizer's raw answer beside the text only when asked", () => {
    const answer = {text: 'peter,who\n', error: null, ms: 10, cancelled: false};
    expect(readingToStore(answer)).toEqual({status: 'done', text: 'peter, who', error: null, ms: 10});
    expect(readingToStore(answer, true)).toEqual({status: 'done', text: 'peter, who', error: null, ms: 10, raw: 'peter,who\n'});
    expect(readingToStore({text: ' ', error: null, ms: 10, cancelled: false}, true)).toMatchObject({status: 'empty', raw: ' '});
    expect(readingToStore({text: '', error: '117: Recognition failed', ms: 4, cancelled: false}, true)).not.toHaveProperty('raw');
  });

  it('stores the normalized text, or empty when nothing was read', () => {
    expect(readingToStore({text: ' one\ntwo ', error: null, ms: 10, cancelled: false})).toMatchObject({status: 'done', text: 'one two'});
    expect(readingToStore({text: '  ', error: null, ms: 10, cancelled: false})).toMatchObject({status: 'empty', text: ''});
  });
});
