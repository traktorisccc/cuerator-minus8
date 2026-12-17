'use strict';
// 0.9.6 (ideja 11): atjauninājumu publiskā atslēga (ed25519, SPKI DER base64). Ar to rīks pārbauda, ka relīzi parakstījis -8.
// Privātā atslēga — tikai -8 Mac (~/.cuerator/release-key.pem, chmod 600), nekad repozitorijā.
// Izveido uz Mac: npm run release:key (pārraksta šo failu). null — atslēgas vēl nav: rīks atjauninājumus rāda, bet neinstalē.
module.exports = { PUBLIC_KEY: 'MCowBQYDK2VwAyEAkb3tFp9UHMKZusPJNoVUYpNEwb9+9cb07YhR3YpJvHY=' };
