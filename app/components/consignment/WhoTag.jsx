/* eslint-disable react/prop-types */

// Shows whether a person is an online seller (has a store account and ships
// their own items) or an in-store consignor.
export default function WhoTag({ consignor }) {
  if (!consignor) return null;
  const online = Boolean(consignor.customerId);
  return (
    <span className={`consignment-who-tag ${online ? 'is-online' : 'is-store'}`}>
      {online ? 'Online seller' : 'In-store'}
    </span>
  );
}
