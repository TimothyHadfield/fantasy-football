// A count in words, for the sentences that say how many spots or teams there
// are. The league says how many: a sentence must not assume nine and ten.

const COUNT_WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine',
  'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen'];

export const countWord = (n) => COUNT_WORDS[n] || String(n);

/**
 * "nine " for "the other nine squads", off a league's own teams. Empty while
 * no league has been read: the notes are drawn then too, and "the other
 * squads" is still true.
 */
export const othersOf = (data) => {
  const n = data && data.teams ? data.teams.length - 1 : 0;
  return n > 0 ? `${countWord(n)} ` : '';
};
