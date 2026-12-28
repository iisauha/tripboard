-- The icon someone picked for an event, or empty for its kind's own. The names are the ones in
-- src/trip/eventIcons.ts. The rules for who can read and change items cover it.
alter table public.items
  add column icon text,
  add constraint items_icon_check check (icon in (
    'coffee', 'tea', 'croissant', 'bread', 'cupcake', 'cake', 'icecream', 'cookie', 'fruit', 'pizza', 'burger', 'taco', 'noodles', 'rice', 'steak', 'fish', 'wine', 'beer', 'cocktail',
    'museum', 'castle', 'church', 'art', 'theater', 'music', 'party', 'camera', 'spa', 'beach', 'swim', 'boat', 'hike', 'mountain', 'park', 'animals', 'rides', 'shopping', 'sports'
  ));
