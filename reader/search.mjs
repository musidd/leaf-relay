// Follow-up searches run against the recovered bytes. They have their own
// result roots. They never replace or extend the publisher's receipt.
import {
  evaluateKnowledgeQueryPolicyV5,
  mountKnowledgeImageV5,
  queryKnowledgeImageV5,
} from '@knolo/core';

export function findNotes(bytes, record, input) {
  const words = input.trim().toLowerCase().split(/\s+/);
  if (words.length > 5 || !words.every((word) => /^[\p{L}\p{M}\p{N}]{1,32}$/u.test(word)))
    throw Error('Use one to five words of up to 32 letters or digits each.');
  const image = mountKnowledgeImageV5(bytes);
  if (image.stateRoot !== record.pack.stateRoot) throw Error('Different edition.');
  const result = queryKnowledgeImageV5(image, {
    version: 1,
    source: 'knowledge-image-v5',
    kind: 'chunk',
    filters: [],
    search: null,
    limit: 4,
    textQuery: {
      mode: 'all',
      terms: [...new Set(words)].map((text) => ({ text, phrase: false })),
      rank: 'relevance',
    },
  });
  for (const action of ['query', 'read']) {
    const check = evaluateKnowledgeQueryPolicyV5(image, result, record.policy, record.principal, action);
    if (check.decision !== 'allow') throw Error('The guide does not allow this lookup.');
  }
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  const notes = result.hits.map(({ objectId }) => {
    const doc = image.objects.find((o) => o.id === objectId && o.kind === 'chunk');
    if (!doc) throw Error('The matching note is missing.');
    return utf8.decode(doc.bytes);
  });
  return { result, notes };
}
