/* eslint-disable react/prop-types */
import { useEffect, useRef } from 'react';
import { departmentFor, itemTypeFor, storeDetailOptions } from '../../lib/recordDetails';

const FIELDS = [
  { key: 'itemType', label: 'Type' },
  { key: 'department', label: 'For' },
  { key: 'ageGroup', label: 'Age' },
];

// Type, For and Age: where a product shows inside its category in the store
// menu. hints: words about the product (its type, its name) used to fill
// them in until someone picks. Without hints nothing is filled in.
export default function StoreDetailFields({
  kind,
  hints = null,
  values,
  onChange,
  labelClass = 'consignment-label',
}) {
  const options = storeDetailOptions(kind);
  const picked = useRef({});
  const department = hints ? departmentFor(hints) : '';
  const suggested = {
    itemType: hints ? itemTypeFor(kind, hints) : '',
    department,
    ageGroup: ['Men', 'Women'].includes(department) ? 'Adults (18+)' : '',
  };

  useEffect(() => {
    const patch = {};
    for (const { key } of FIELDS) {
      const now = values[key] || '';
      const valid = options[key].includes(now);
      // A pick that doesn't exist in the new category no longer counts.
      if (now && !valid) picked.current[key] = false;
      const keep = valid && (!hints || picked.current[key]);
      const cleared = hints && now === '' && picked.current[key] && options[key].length > 0;
      const next = keep || cleared ? now : hints && options[key].includes(suggested[key]) ? suggested[key] : '';
      if (next !== now) patch[key] = next;
    }
    if (Object.keys(patch).length) onChange(patch);
    // Only a new kind or a new suggestion changes what's filled in.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, suggested.itemType, suggested.department, suggested.ageGroup]);

  return FIELDS.filter(({ key }) => options[key].length > 0).map(({ key, label }) => (
    <div className="consignment-form-field" key={key}>
      <label className={labelClass} htmlFor={`store-${key}`}>{label}</label>
      <select
        id={`store-${key}`}
        className="consignment-select"
        value={options[key].includes(values[key]) ? values[key] : ''}
        onChange={(event) => {
          picked.current[key] = true;
          onChange({ [key]: event.target.value });
        }}
      >
        <option value="">Not set</option>
        {options[key].map((option) => <option key={option} value={option}>{option}</option>)}
      </select>
    </div>
  ));
}
