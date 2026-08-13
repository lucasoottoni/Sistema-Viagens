-- Supermarkets deserve their own itinerary category instead of being mixed with shops.
alter type public.itinerary_item_category
add value if not exists 'supermarket' after 'restaurant';
