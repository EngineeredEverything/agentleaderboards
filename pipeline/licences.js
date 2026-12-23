'use strict';
// Readable names for the licence ids that Hugging Face model cards use.
// The raw id stays in the data (weights.licence); this only names it for people.
// "other" means the card points to the maker's own terms.
const NAMES = {
  'apache-2.0': 'Apache 2.0', mit: 'MIT', 'bsd-3-clause': 'BSD 3-Clause', 'bsd-2-clause': 'BSD 2-Clause',
  'cc-by-4.0': 'CC BY 4.0', 'cc-by-sa-4.0': 'CC BY-SA 4.0', 'cc-by-nc-4.0': 'CC BY-NC 4.0',
  'cc-by-nc-sa-4.0': 'CC BY-NC-SA 4.0', 'cc-by-nc-nd-4.0': 'CC BY-NC-ND 4.0', 'cc0-1.0': 'CC0',
  'gpl-3.0': 'GPL 3.0', 'agpl-3.0': 'AGPL 3.0', 'lgpl-3.0': 'LGPL 3.0', 'mpl-2.0': 'MPL 2.0',
  'openrail': 'OpenRAIL', 'openrail++': 'OpenRAIL++', 'creativeml-openrail-m': 'CreativeML OpenRAIL-M',
  'bigscience-openrail-m': 'BigScience OpenRAIL-M', gemma: 'Gemma terms', 'llama2': 'Llama 2 community licence',
  'llama3': 'Llama 3 community licence', 'llama3.1': 'Llama 3.1 community licence',
  'llama3.2': 'Llama 3.2 community licence', 'llama3.3': 'Llama 3.3 community licence',
  'llama4': 'Llama 4 community licence', other: "maker's own licence", unknown: 'licence not stated',
};
const name = (id) => {
  if (!id) return null;
  const k = String(id).toLowerCase();
  if (NAMES[k]) return NAMES[k];
  const llama = k.match(/^llama(\d+(?:\.\d+)?)$/);
  if (llama) return `Llama ${llama[1]} community licence`;
  return String(id);
};
// True only when the licence id itself says non-commercial; null means "read
// the licence", never "commercial use is fine".
const nonCommercial = (id) => (id && /(^|-)nc(-|$)|non-?commercial|research/i.test(String(id))) ? true : null;
module.exports = { name, nonCommercial };
