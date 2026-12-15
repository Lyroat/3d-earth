// Teaching navigation groups; geometry and IDs are checked against shell-data.json.
export const OTHER_PLATE_ID = 15;
// A teaching group's internal source boundaries are not its outer perimeter.
export function isGroupBoundary(parts, codes) {
  return parts.some(code => codes.includes(code)) && parts.some(code => !codes.includes(code));
}
export const PLATE_GROUPS = [
  {
    "id": 1,
    "nameKey": "plate.EU",
    "color": "#4fc3f7",
    "codes": [
      "EU",
      "SU",
      "BU",
      "AM",
      "YA",
      "ON",
      "OK",
      "AT",
      "AS",
      "BS",
      "MS"
    ],
    "lng": 84.13,
    "lat": 52.4907
  },
  {
    "id": 2,
    "nameKey": "plate.AF",
    "color": "#e57373",
    "codes": [
      "AF"
    ],
    "lng": 2.7492,
    "lat": -0.3748
  },
  {
    "id": 3,
    "nameKey": "plate.AR",
    "color": "#FFD54F",
    "codes": [
      "AR"
    ],
    "lng": 47.0607,
    "lat": 23.6786
  },
  {
    "id": 4,
    "nameKey": "plate.IO",
    "color": "#81c784",
    "codes": [
      "IN",
      "AU"
    ],
    "lng": 111.5727,
    "lat": -21.5469
  },
  {
    "id": 5,
    "nameKey": "plate.PA",
    "color": "#ba68c8",
    "codes": [
      "PA"
    ],
    "lng": -157.2377,
    "lat": 1.5655
  },
  {
    "id": 6,
    "nameKey": "plate.PS",
    "color": "#4dd0e1",
    "codes": [
      "PS"
    ],
    "lng": 133.4518,
    "lat": 18.3425
  },
  {
    "id": 7,
    "nameKey": "plate.JF",
    "color": "#ff8a65",
    "codes": [
      "JF"
    ],
    "lng": -127.53,
    "lat": 45.4266
  },
  {
    "id": 8,
    "nameKey": "plate.CO",
    "color": "#aed581",
    "codes": [
      "CO"
    ],
    "lng": -94.6593,
    "lat": 8.3712
  },
  {
    "id": 9,
    "nameKey": "plate.NZ",
    "color": "#f06292",
    "codes": [
      "NZ"
    ],
    "lng": -92.1423,
    "lat": -19.9426
  },
  {
    "id": 10,
    "nameKey": "plate.AMERICAS",
    "color": "#7986cb",
    "codes": [
      "NA",
      "SA"
    ],
    "lng": -62.2974,
    "lat": 25.2945
  },
  {
    "id": 11,
    "nameKey": "plate.CA",
    "color": "#fff176",
    "codes": [
      "CA"
    ],
    "lng": -73.1341,
    "lat": 15.0385
  },
  {
    "id": 12,
    "nameKey": "plate.AN",
    "color": "#a1887f",
    "codes": [
      "AN"
    ],
    "lng": 57.7805,
    "lat": -83.6123
  },
  {
    "id": 13,
    "nameKey": "plate.SC",
    "color": "#80cbc4",
    "codes": [
      "SC"
    ],
    "lng": -50.4438,
    "lat": -57.2887
  },
  {
    "id": 14,
    "nameKey": "plate.SO",
    "color": "#dfb979",
    "codes": [
      "SO"
    ],
    "lng": 48.421,
    "lat": -13.1061
  }
];
