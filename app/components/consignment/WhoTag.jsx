/* eslint-disable react/prop-types */

// Shows whether a person is an online seller (has a store account and ships
// their own items) or an in-store consignor.
// An online seller: has a store login, was approved as a seller, or has a
// seller shop name (demo sellers are set up without a login). The filters
// use this too, so the tag and the filters always agree.
export function isOnlineSeller(consignor) {
  return Boolean(
    consignor?.customerId
    || consignor?.sellerStatus === 'approved'
    || consignor?.sellerApplication?.shopName,
  );
}

export default function WhoTag({ consignor }) {
  if (!consignor) return null;
  const online = isOnlineSeller(consignor);
  return (
    <span className={`consignment-who-tag ${online ? 'is-online' : 'is-store'}`}>
      {online ? 'Online seller' : 'In-store'}
    </span>
  );
}
