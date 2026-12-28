-- The photo search used to confuse Porto with Porto Alegre in Brazil. The app now tells
-- them apart, and this corrects any place saved with that one wrong photo. Nothing else changes.
update public.trip_cities set
  photo_url = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/69/View_of_Porto_old_town_from_Cais_de_Gaia_with_Porto_Cathedral%2C_20250605_1623_9881.jpg/1280px-View_of_Porto_old_town_from_Cais_de_Gaia_with_Porto_Cathedral%2C_20250605_1623_9881.jpg',
  photo_page = 'https://commons.wikimedia.org/wiki/File:View_of_Porto_old_town_from_Cais_de_Gaia_with_Porto_Cathedral,_20250605_1623_9881.jpg',
  photo_credit = 'Jakub Hałun, CC BY 4.0'
where photo_page = 'https://commons.wikimedia.org/wiki/File:Porto_Alegre_-_Brazil_Landscape-Night.jpg'
  and name !~* 'alegre';
