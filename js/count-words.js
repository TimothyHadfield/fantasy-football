// A count in words, for the sentences that say how many spots or teams there
// are. The league says how many: a sentence must not assume nine and ten.

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen'];

export const countWord = (n) => COUNT_WORDS[n] || String(n);
