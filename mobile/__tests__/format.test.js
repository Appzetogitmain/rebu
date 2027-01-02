import { maskPhone } from '../src/utils/format';

describe('maskPhone', () => {
  it('hides the middle of a ten-digit Indian number', () => {
    expect(maskPhone('8909090909')).toBe('+91 ••••••0909');
  });
  it('keeps a country code that is already there', () => {
    expect(maskPhone('918909090909')).toBe('+91 ••••••0909');
    expect(maskPhone('+1 415 555 0909')).toBe('+1 ••••••0909');
  });
  it('ignores spaces and punctuation', () => {
    expect(maskPhone('+91 89090 90909')).toBe('+91 ••••••0909');
  });
  it('copes with a short or missing number', () => {
    expect(maskPhone('')).toBe('');
    expect(maskPhone(null)).toBe('');
    expect(maskPhone('12345')).toBe('+91 •2345');
  });
});
