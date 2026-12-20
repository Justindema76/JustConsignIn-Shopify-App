/* eslint-disable react/prop-types */

// Shows whether a person is an online seller (has a store account and ships
// their own items) or an in-store consignor.
export default function WhoTag({ consignor }) {
  if (!consignor) return null;
  // An online seller: has a store login, was approved as a seller, or has a
  // seller shop name (demo sellers are set up without a login).
  const online = Boolean(
    consignor.customerId
    || consignor.sellerStatus === 'approved'
    || consignor.sellerApplication?.shopName,
  );
  return (
    <span className={`consignment-who-tag ${online ? 'is-online' : 'is-store'}`}>
      {online ? 'Online seller' : 'In-store'}
    </span>
  );
}
