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

  it('stores the normalized text, or empty when nothing was read', () => {
    expect(readingToStore({text: ' one\ntwo ', error: null, ms: 10, cancelled: false})).toMatchObject({status: 'done', text: 'one two'});
    expect(readingToStore({text: '  ', error: null, ms: 10, cancelled: false})).toMatchObject({status: 'empty', text: ''});
  });
});
