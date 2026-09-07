export interface Coordinates {
  latitude: number;
  longitude: number;
}

export interface LocationAddressComponent {
  longText: string;
  shortText?: string;
  types: string[];
}

export interface ResolvedAddress {
  formattedAddress: string;
  latitude: number;
  longitude: number;
  placeId: string | null;
  pincode: string | null;
  city: string | null;
  state: string | null;
  countryCode: string | null;
  components: LocationAddressComponent[];
}

export interface PlaceAutocompletePrediction {
  placeId: string;
  placeResourceName: string | null;
  primaryText: string;
  secondaryText: string | null;
  fullText: string;
}

export interface PlaceDetailsResult extends ResolvedAddress {
  name: string | null;
  types: string[];
  googleMapsUri: string | null;
}

export interface ReverseGeocodeResult {
  address: {
    formattedAddress: string;
    addressLine1: string;
    addressLine2: string;
    city: string;
    state: string;
    district: string;
    pincode: string;
    country: string;
    latitude: number;
    longitude: number;
  };
}
