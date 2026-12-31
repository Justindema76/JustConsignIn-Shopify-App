/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from 'react';
import { getStoreProductTypes } from '../../consignmentApi';
import { productTypeFor, sameText, storeDetailOptions, typeName } from '../../lib/recordDetails';

const NEW = '__new__';

// The product's type, which is Shopify's own Product type. Lists the types
// the store already uses, then suggestions for the category; anything else
// can be typed in. hints: words about the product (its type, its name) used
// to fill it in until someone picks. Without hints nothing is filled in.
export default function ProductTypeField({
  value: saved,
  onChange,
  kind = '',
  category = '',
  hints = null,
  inMenu = false,
  labelClass = 'consignment-label',
  id = 'product-type',
}) {
  const [storeTypes, setStoreTypes] = useState([]);
  const [adding, setAdding] = useState(false);
  const picked = useRef(false);
  const lastKind = useRef(kind);
  const value = typeName(saved, category);

  useEffect(() => {
    let cancelled = false;
    getStoreProductTypes().then((types) => { if (!cancelled) setStoreTypes(types); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const suggested = hints ? productTypeFor(kind, hints, storeTypes) : '';
  useEffect(() => {
    if (lastKind.current !== kind) {
      // "Shorts" picked for Clothing doesn't stay when it moves to Books.
      const before = storeDetailOptions(lastKind.current).itemType;
      lastKind.current = kind;
      if (picked.current && !adding && before.includes(value) && !storeDetailOptions(kind).itemType.includes(value)) {
        picked.current = false;
        if (!hints) onChange('');
      }
    }
    if (hints && !picked.current && !adding && suggested !== value) onChange(suggested);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, suggested, value]);

  const listed = storeTypes.filter((type) => !sameText(type, category));
  const suggestions = storeDetailOptions(kind).itemType.filter((type) => !listed.some((entry) => sameText(entry, type)));
  const current = [...listed, ...suggestions].find((type) => sameText(type, value)) || value;
  const other = value && !listed.includes(current) && !suggestions.includes(current) ? value : '';
  const own = (other ? [...listed, other] : listed).slice().sort((a, b) => a.localeCompare(b));

  return (
    <div className="consignment-form-field">
      <label className={labelClass} htmlFor={id}>Type</label>
      <select
        id={id}
        className="consignment-select"
        value={adding ? NEW : current}
        onChange={(event) => {
          picked.current = true;
          setAdding(event.target.value === NEW);
          onChange(event.target.value === NEW ? '' : event.target.value);
        }}
      >
        <option value="">Not set</option>
        <option value={NEW}>+ Add a new type</option>
        {own.length > 0 && (
          <optgroup label="Already in your store">
            {own.map((type) => <option key={type} value={type}>{type}</option>)}
          </optgroup>
        )}
        {suggestions.length > 0 && (
          <optgroup label={category ? `Suggestions for ${category}` : 'Suggestions'}>
            {suggestions.map((type) => <option key={type} value={type}>{type}</option>)}
          </optgroup>
        )}
      </select>
      {adding && (
        <input
          className="consignment-input"
          style={{ marginTop: 8 }}
          aria-label="New type"
          maxLength={100}
          // eslint-disable-next-line jsx-a11y/no-autofocus
          autoFocus
          value={value}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
      <div className="consignment-row-sub">
        {inMenu && value && category
          ? `Shows under ${category} › ${value} in your store menu.`
          : 'This is the product type in Shopify.'}
      </div>
    </div>
  );
}
