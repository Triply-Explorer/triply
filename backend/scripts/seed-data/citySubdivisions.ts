/**
 * GeoNames populated places (population >= 100,000) that are verified subdivisions of a larger
 * city in the catalog (districts, boroughs, arrondissements, wards): not destinations of their own.
 *
 * Distance is only used to find candidates (another catalog city with population >= 1,000,000
 * within 20 km). A candidate is listed only with Wikidata evidence (CC0), the Wikidata item
 * being linked to the GeoNames id by property P1566:
 * - instance of (P31) a subdivision class that names the parent city (e.g. municipal
 *   arrondissement of France, borough of New York City, area of London), or
 * - located in (P131, up to two levels) the parent city's own Wikidata item, and not an instance
 *   of a self-governing city class (city of Japan, city in the United States, county-level city
 *   of China, ...): such cities inside a metropolis (Musashino, Kawasaki) stay in the catalog.
 *
 * Candidates without such evidence stay in the catalog. Queried 2026-12-12 at
 * https://query.wikidata.org/; see prisma/seed-data/SOURCES.md.
 */
export interface CitySubdivision {
  geonamesId: number;
  /** GeoNames name, for review only. */
  name: string;
  parentGeonamesId: number;
  wikidata: string[];
  evidence: string;
}

export const CITY_SUBDIVISIONS: readonly CitySubdivision[] = [
  { geonamesId: 5962204, name: 'Gloucester', parentGeonamesId: 6094817, wikidata: ['Q784440'], evidence: 'P131 located in Ottawa' },
  { geonamesId: 6087029, name: 'Nepean', parentGeonamesId: 6094817, wikidata: ['Q1639083'], evidence: 'P131 located in Ottawa' },
  { geonamesId: 8556295, name: 'Orléans', parentGeonamesId: 6094817, wikidata: ['Q3356503'], evidence: 'instance of Q139893101 (urban sub-area of Ottawa)' },
  { geonamesId: 2593460, name: 'Masina', parentGeonamesId: 2314302, wikidata: ['Q3297273'], evidence: 'P131 located in Kinshasa' },
  { geonamesId: 2595323, name: 'Marcory', parentGeonamesId: 2293538, wikidata: ['Q3290197'], evidence: 'P131 located in Abidjan' },
  { geonamesId: 1787824, name: 'Tongshan', parentGeonamesId: 10630003, wikidata: ['Q1197650'], evidence: 'P131 located in Xuzhou' },
  { geonamesId: 1788245, name: 'Xiuying', parentGeonamesId: 1809078, wikidata: ['Q1339902'], evidence: 'P131 located in Haikou' },
  { geonamesId: 1789496, name: 'Xigang', parentGeonamesId: 1786657, wikidata: ['Q10879735'], evidence: 'P131 located in Yinchuan' },
  { geonamesId: 1795184, name: 'Shilong', parentGeonamesId: 1812545, wikidata: ['Q836034'], evidence: 'P131 located in Dongguan' },
  { geonamesId: 1801401, name: 'Majie', parentGeonamesId: 1804651, wikidata: ['Q14179558'], evidence: 'P131 located in Kunming' },
  { geonamesId: 1801615, name: 'Maba', parentGeonamesId: 1795874, wikidata: ['Q14331791'], evidence: 'P131 located in Shaoguan' },
  { geonamesId: 1801799, name: 'Luoyang', parentGeonamesId: 1806776, wikidata: ['Q14392355'], evidence: 'P131 located in Huizhou' },
  { geonamesId: 1807301, name: 'Dasha', parentGeonamesId: 1809858, wikidata: ['Q10936222'], evidence: 'P131 located in Guangzhou' },
  { geonamesId: 1807544, name: 'Daxing', parentGeonamesId: 1816670, wikidata: ['Q28798359'], evidence: 'P131 located in Beijing' },
  { geonamesId: 1810437, name: 'Gaoping', parentGeonamesId: 1800146, wikidata: ['Q1200060'], evidence: 'P131 located in Nanchong' },
  { geonamesId: 1816221, name: 'Buhe', parentGeonamesId: 1805540, wikidata: ['Q10930194'], evidence: 'P131 located in Jingzhou' },
  { geonamesId: 1916862, name: 'Shijie', parentGeonamesId: 1812545, wikidata: ['Q7496512'], evidence: 'P131 located in Dongguan' },
  { geonamesId: 2034638, name: 'Sujiatun', parentGeonamesId: 2034937, wikidata: ['Q28805018'], evidence: 'P131 located in Shenyang' },
  { geonamesId: 2035980, name: 'Longfeng', parentGeonamesId: 2037860, wikidata: ['Q11180893'], evidence: 'P131 located in Daqing' },
  { geonamesId: 2036403, name: 'Jiupu', parentGeonamesId: 2038632, wikidata: ['Q28857645'], evidence: 'P131 located in Anshan' },
  { geonamesId: 2037620, name: 'Dongling', parentGeonamesId: 2034937, wikidata: ['Q28809391'], evidence: 'P131 located in Shenyang' },
  { geonamesId: 3568342, name: 'Arroyo Naranjo', parentGeonamesId: 3553478, wikidata: ['Q23806713'], evidence: 'P131 located in Havana' },
  { geonamesId: 3124964, name: 'Ciudad Lineal', parentGeonamesId: 3117735, wikidata: ['Q1763694'], evidence: 'instance of Q3032114 (district of Madrid)' },
  { geonamesId: 3125239, name: 'Chamartín', parentGeonamesId: 3117735, wikidata: ['Q1766348'], evidence: 'instance of Q3032114 (district of Madrid)' },
  { geonamesId: 2970479, name: 'Paris 15 Vaugirard', parentGeonamesId: 2988507, wikidata: ['Q191066'], evidence: 'instance of Q702842 (municipal arrondissement of France)' },
  { geonamesId: 2983854, name: 'Paris 12 Reuilly', parentGeonamesId: 2988507, wikidata: ['Q171689'], evidence: 'instance of Q702842 (municipal arrondissement of France)' },
  { geonamesId: 2986082, name: 'Paris 11 Popincourt', parentGeonamesId: 2988507, wikidata: ['Q169293'], evidence: 'instance of Q702842 (municipal arrondissement of France)' },
  { geonamesId: 2988394, name: 'Paris 16 Passy', parentGeonamesId: 2988507, wikidata: ['Q1241308','Q194420'], evidence: 'instance of Q702842 (municipal arrondissement of France)' },
  { geonamesId: 2989781, name: 'Paris 14 Observatoire', parentGeonamesId: 2988507, wikidata: ['Q187153'], evidence: 'instance of Q702842 (municipal arrondissement of France)' },
  { geonamesId: 2994540, name: 'Paris 20 Ménilmontant', parentGeonamesId: 2988507, wikidata: ['Q2701404'], evidence: 'P131 located in Paris' },
  { geonamesId: 3015772, name: 'Paris 13 Gobelins', parentGeonamesId: 2988507, wikidata: ['Q175129'], evidence: 'instance of Q702842 (municipal arrondissement of France)' },
  { geonamesId: 3029372, name: 'Paris 19 Buttes-Chaumont', parentGeonamesId: 2988507, wikidata: ['Q204622'], evidence: 'instance of Q702842 (municipal arrondissement of France)' },
  { geonamesId: 3029374, name: 'Paris 18 Buttes-Montmartre', parentGeonamesId: 2988507, wikidata: ['Q186115'], evidence: 'P131 located in Paris' },
  { geonamesId: 3034610, name: 'Paris 17 Batignolles-Monceau', parentGeonamesId: 2988507, wikidata: ['Q575565'], evidence: 'instance of Q252916 (administrative quarter of Paris)' },
  { geonamesId: 2634341, name: 'City of Westminster', parentGeonamesId: 2643743, wikidata: ['Q189960'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2634838, name: 'Walthamstow', parentGeonamesId: 2643743, wikidata: ['Q2321784'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2635608, name: 'Tottenham', parentGeonamesId: 2643743, wikidata: ['Q503375'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2636503, name: 'Sutton', parentGeonamesId: 2643743, wikidata: ['Q3139238'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2646003, name: 'Islington', parentGeonamesId: 2643743, wikidata: ['Q125163'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2646277, name: 'Ilford', parentGeonamesId: 2643743, wikidata: ['Q2297044'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2647425, name: 'Harrow', parentGeonamesId: 2643743, wikidata: ['Q54961'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2649997, name: 'Enfield Town', parentGeonamesId: 2643743, wikidata: ['Q544939'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2651817, name: 'Croydon', parentGeonamesId: 2643743, wikidata: ['Q2213391'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 2656333, name: 'Barking', parentGeonamesId: 2643743, wikidata: ['Q377720'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 11777624, name: 'Archway', parentGeonamesId: 2643743, wikidata: ['Q123369'], evidence: 'instance of Q2755753 (area of London)' },
  { geonamesId: 1213614, name: 'Sunggal', parentGeonamesId: 1214520, wikidata: ['Q12518013'], evidence: 'P131 located in Medan' },
  { geonamesId: 1632937, name: 'Pamulang', parentGeonamesId: 8581443, wikidata: ['Q3361928'], evidence: 'P131 located in South Tangerang' },
  { geonamesId: 1252758, name: 'Yelahanka', parentGeonamesId: 1277333, wikidata: ['Q720231'], evidence: 'P131 located in Bengaluru' },
  { geonamesId: 1256922, name: 'Secunderabad', parentGeonamesId: 1269843, wikidata: ['Q1003502'], evidence: 'instance of Q112791080 (zone of Greater Hyderabad Municipal Corporation)' },
  { geonamesId: 1259652, name: 'Pimpri', parentGeonamesId: 7626690, wikidata: ['Q11941642'], evidence: 'P131 located in Pimpri-Chinchwad' },
  { geonamesId: 1265767, name: 'Kukatpally', parentGeonamesId: 1269843, wikidata: ['Q2237435'], evidence: 'P131 located in Hyderabad' },
  { geonamesId: 1465594, name: 'Madhavaram', parentGeonamesId: 1264527, wikidata: ['Q1701113'], evidence: 'P131 located in Chennai' },
  { geonamesId: 7802746, name: 'Sadr City', parentGeonamesId: 98182, wikidata: ['Q1017715'], evidence: 'P131 located in Baghdad' },
  { geonamesId: 1309233, name: 'Mingaladon', parentGeonamesId: 1298824, wikidata: ['Q4392136'], evidence: 'P131 located in Yangon' },
  { geonamesId: 3514450, name: 'Xochimilco', parentGeonamesId: 3530597, wikidata: ['Q27767593','Q643026'], evidence: 'instance of Q2734310 (territorial demarcation of Mexico City)' },
  { geonamesId: 3515428, name: 'Tlalpan', parentGeonamesId: 3530597, wikidata: ['Q408187'], evidence: 'instance of Q2734310 (territorial demarcation of Mexico City)' },
  { geonamesId: 3523760, name: 'Magdalena Contreras', parentGeonamesId: 3530597, wikidata: ['Q20237086'], evidence: 'P131 located in Mexico City' },
  { geonamesId: 3526683, name: 'Iztapalapa', parentGeonamesId: 3530597, wikidata: ['Q5923757'], evidence: 'P131 located in Mexico City' },
  { geonamesId: 3530139, name: 'Coyoacán', parentGeonamesId: 3530597, wikidata: ['Q20135344'], evidence: 'P131 located in Mexico City' },
  { geonamesId: 3827406, name: 'Benito Juarez', parentGeonamesId: 3530597, wikidata: ['Q20274837','Q2356998','Q27778568'], evidence: 'instance of Q2734310 (territorial demarcation of Mexico City)' },
  { geonamesId: 7090987, name: 'Bagong Silangan', parentGeonamesId: 1692192, wikidata: ['Q4842071'], evidence: 'P131 located in Quezon City' },
  { geonamesId: 755330, name: 'Wola', parentGeonamesId: 756135, wikidata: ['Q1020136'], evidence: 'P131 located in Warsaw' },
  { geonamesId: 757065, name: 'Targówek', parentGeonamesId: 756135, wikidata: ['Q1247360'], evidence: 'P131 located in Warsaw' },
  { geonamesId: 764484, name: 'Mokotów', parentGeonamesId: 756135, wikidata: ['Q1634585'], evidence: 'P131 located in Warsaw' },
  { geonamesId: 776029, name: 'Bielany', parentGeonamesId: 756135, wikidata: ['Q857304'], evidence: 'P131 located in Warsaw' },
  { geonamesId: 776103, name: 'Białołeka', parentGeonamesId: 756135, wikidata: ['Q855983'], evidence: 'P131 located in Warsaw' },
  { geonamesId: 776251, name: 'Bemowo', parentGeonamesId: 756135, wikidata: ['Q7101'], evidence: 'P131 located in Warsaw' },
  { geonamesId: 6545326, name: 'Ursynów', parentGeonamesId: 756135, wikidata: ['Q1280107'], evidence: 'P131 located in Warsaw' },
  { geonamesId: 6545348, name: 'Praga Południe', parentGeonamesId: 756135, wikidata: ['Q2107492'], evidence: 'P131 located in Warsaw' },
  { geonamesId: 1880348, name: 'Punggol', parentGeonamesId: 1880252, wikidata: ['Q7260156'], evidence: 'instance of Q104527265 (planning area of Singapore)' },
  { geonamesId: 1881955, name: 'Jurong West', parentGeonamesId: 1880252, wikidata: ['Q6315392'], evidence: 'instance of Q104527265 (planning area of Singapore)' },
  { geonamesId: 1884737, name: 'Choa Chu Kang New Town', parentGeonamesId: 1880252, wikidata: ['Q1069101'], evidence: 'instance of Q104527265 (planning area of Singapore)' },
  { geonamesId: 7289760, name: 'Sengkang New Town', parentGeonamesId: 1880252, wikidata: ['Q10861365','Q7450577'], evidence: 'instance of Q104527265 (planning area of Singapore)' },
  { geonamesId: 7026785, name: 'Chatuchak', parentGeonamesId: 1609350, wikidata: ['Q1936390'], evidence: 'P131 located in Bangkok' },
  { geonamesId: 738377, name: 'Ümraniye', parentGeonamesId: 745044, wikidata: ['Q334924','Q49369668'], evidence: 'P131 located in Istanbul' },
  { geonamesId: 751324, name: 'Bağcılar', parentGeonamesId: 745044, wikidata: ['Q49345638','Q746516'], evidence: 'P131 located in Istanbul' },
  { geonamesId: 6947637, name: 'Ataşehir', parentGeonamesId: 745044, wikidata: ['Q49344749'], evidence: 'P131 located in Istanbul' },
  { geonamesId: 6947639, name: 'Başakşehir', parentGeonamesId: 745044, wikidata: ['Q49345654'], evidence: 'P131 located in Istanbul' },
  { geonamesId: 7627067, name: 'Bahçelievler', parentGeonamesId: 745044, wikidata: ['Q49345180','Q788634'], evidence: 'P131 located in Istanbul' },
  { geonamesId: 7628416, name: 'Sultangazi', parentGeonamesId: 745044, wikidata: ['Q49368460'], evidence: 'P131 located in Istanbul' },
  { geonamesId: 1673816, name: 'Fengshan', parentGeonamesId: 1673820, wikidata: ['Q633500'], evidence: 'P131 located in Kaohsiung' },
  { geonamesId: 5110266, name: 'The Bronx', parentGeonamesId: 5128581, wikidata: ['Q18426'], evidence: 'instance of Q408804 (borough of New York City)' },
  { geonamesId: 5110302, name: 'Brooklyn', parentGeonamesId: 5128581, wikidata: ['Q18419'], evidence: 'instance of Q408804 (borough of New York City)' },
  { geonamesId: 5125771, name: 'Manhattan', parentGeonamesId: 5128581, wikidata: ['Q11299'], evidence: 'instance of Q408804 (borough of New York City)' },
  { geonamesId: 5133273, name: 'Queens', parentGeonamesId: 5128581, wikidata: ['Q18424'], evidence: 'instance of Q408804 (borough of New York City)' },
  { geonamesId: 5139568, name: 'Staten Island', parentGeonamesId: 5128581, wikidata: ['Q18432'], evidence: 'instance of Q408804 (borough of New York City)' },
];
