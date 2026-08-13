-- PostgreSQL requires the enum value to be committed before it is used.
alter type public.itinerary_item_category add value if not exists 'lodging';
