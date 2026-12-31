/* eslint-disable react/prop-types */
import { useEffect, useId, useState } from 'react';
import { getStoreBrands } from '../../consignmentApi';

// A brand: pick one already saved in Shopify, or type a new one.
export default function BrandInput({ value, onChange, id }) {
  const listId = useId();
  const [brands, setBrands] = useState([]);
  useEffect(() => {
    let cancelled = false;
    getStoreBrands().then((found) => { if (!cancelled) setBrands(found); }).catch(() => {});
    return () => { cancelled = true; };
  }, []);
  return (
    <>
      <input id={id} className="consignment-input" list={listId} maxLength={100} value={value || ''} onChange={onChange} />
      <datalist id={listId}>{brands.map((brand) => <option key={brand} value={brand} />)}</datalist>
    </>
  );
}
