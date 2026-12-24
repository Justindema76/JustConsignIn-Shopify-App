// An online seller: has a store login as a seller, was approved as one, or
// has a seller shop name (demo sellers are set up without a login).
// In-store consignors have none of these, even with their own dashboard.
export function isOnlineSeller(consignor) {
  return Boolean(
    consignor?.customerId
    || consignor?.sellerStatus === 'approved'
    || consignor?.sellerApplication?.shopName,
  );
}
