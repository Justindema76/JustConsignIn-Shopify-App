import { redirect } from 'react-router';

// This page lives in Settings now. Keep Shopify's address details on the way.
export const loader = ({ request }) => {
  const url = new URL(request.url);
  throw redirect(`/app/settings/social${url.search}`);
};
