// Common airports so the time zone fills itself in. Others ask for it.
const zones: Record<string, string> = {
  'America/New_York': 'JFK:New York,LGA:New York,EWR:Newark,BOS:Boston,PHL:Philadelphia,IAD:Washington,DCA:Washington,BWI:Baltimore,ATL:Atlanta,MIA:Miami,FLL:Fort Lauderdale,MCO:Orlando,TPA:Tampa,CLT:Charlotte,DTW:Detroit',
  'America/Chicago': 'ORD:Chicago,MDW:Chicago,DFW:Dallas,IAH:Houston,AUS:Austin,MSP:Minneapolis,MSY:New Orleans,BNA:Nashville',
  'America/Denver': 'DEN:Denver,SLC:Salt Lake City',
  'America/Phoenix': 'PHX:Phoenix',
  'America/Los_Angeles': 'LAX:Los Angeles,SFO:San Francisco,SAN:San Diego,SEA:Seattle,LAS:Las Vegas,PDX:Portland',
  'America/Puerto_Rico': 'SJU:San Juan',
  'America/Toronto': 'YYZ:Toronto,YUL:Montreal',
  'America/Mexico_City': 'MEX:Mexico City',
  'America/Cancun': 'CUN:Cancun',
  'Europe/London': 'LHR:London,LGW:London,STN:London,LTN:London,MAN:Manchester,EDI:Edinburgh',
  'Europe/Dublin': 'DUB:Dublin',
  'Europe/Lisbon': 'LIS:Lisbon,OPO:Porto,FAO:Faro',
  'Europe/Madrid': 'MAD:Madrid,BCN:Barcelona,AGP:Malaga,SVQ:Seville,VLC:Valencia,PMI:Palma,BIO:Bilbao,IBZ:Ibiza',
  'Europe/Paris': 'CDG:Paris,ORY:Paris,NCE:Nice,LYS:Lyon',
  'Europe/Amsterdam': 'AMS:Amsterdam', 'Europe/Brussels': 'BRU:Brussels',
  'Europe/Berlin': 'FRA:Frankfurt,MUC:Munich,BER:Berlin', 'Europe/Zurich': 'ZRH:Zurich,GVA:Geneva',
  'Europe/Vienna': 'VIE:Vienna', 'Europe/Prague': 'PRG:Prague', 'Europe/Copenhagen': 'CPH:Copenhagen',
  'Europe/Rome': 'FCO:Rome,CIA:Rome,MXP:Milan,LIN:Milan,VCE:Venice,NAP:Naples,FLR:Florence',
  'Europe/Athens': 'ATH:Athens', 'Europe/Istanbul': 'IST:Istanbul', 'Atlantic/Reykjavik': 'KEF:Reykjavik',
  'Asia/Tokyo': 'HND:Tokyo,NRT:Tokyo,KIX:Osaka', 'Asia/Seoul': 'ICN:Seoul', 'Asia/Dubai': 'DXB:Dubai',
}
const airports = new Map(Object.entries(zones).flatMap(([zone, list]) =>
  list.split(',').map((a) => [a.slice(0, 3), { city: a.slice(4), zone }] as const)))

export const airportCities = [...airports.values()]
export const airport = (code: string) => airports.get(code.toUpperCase())
export const allZones = Intl.supportedValuesOf('timeZone')
