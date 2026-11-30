// DEMONSTRATION DATA - fictional family. Pure data module (also used by client unit tests).
const P = (key, first, last, gender, birth, death, extra = {}) => ({ key, first, last, gender, birth, death, ...extra });

export const people = [
  // Generation 1
  P('william', 'William', 'Hale', 'male', '1900-04-12', '1975-09-03', { birth_place: 'York, England', occupation: 'Carpenter', bio: 'Emigrated with Rose in 1926 and founded the family farm.' }),
  P('rose', 'Rose', 'Hale', 'female', '1903', '1980', { middle: 'Anne', birth_place: 'Leeds, England', occupation: 'Schoolteacher' }),
  // Generation 2
  P('arthur', 'Arthur', 'Hale', 'male', '1928-02-20', '2010-11-15', { birth_place: 'Portland, Oregon', occupation: 'Farmer', nickname: 'Art' }),
  P('margaret', 'Margaret', 'Hale', 'female', '1931-07-08', '2018-01-22', { middle: 'Wells', birth_place: 'Salem, Oregon', occupation: 'Nurse', alt: 'Margaret Wells (maiden name)' }),
  P('henry', 'Henry', 'Hale', 'male', '1932', '2001', { birth_place: 'Portland, Oregon', occupation: 'Engineer' }),
  P('carlos', 'Carlos', 'Rivera', 'male', '1932-03-30', '2015-06-11', { birth_place: 'Seville, Spain', occupation: 'Chef', nationality: 'Spanish' }),
  P('elena', 'Elena', 'Rivera', 'female', '1935-12-02', null, { middle: 'Ortiz', birth_place: 'Seville, Spain', current: 'San Diego, California', nationality: 'Spanish', alt: 'Elena Ortiz (maiden name)' }),
  // Generation 3
  P('thomas', 'Thomas', 'Hale', 'male', '1955-05-14', null, { current: 'Portland, Oregon', occupation: 'Architect', nickname: 'Tom' }),
  P('david', 'David', 'Hale', 'male', '1958-09-01', null, { current: 'Seattle, Washington', occupation: 'Pilot' }),
  P('susan', 'Susan', 'Chen', 'female', '1961-01-19', null, { middle: 'Hale', current: 'Vancouver, Canada', occupation: 'Professor', alt: 'Susan Hale (birth name)' }),
  P('peter', 'Peter', 'Hale', 'male', '1960', null, { current: 'Boise, Idaho' }),
  P('maria', 'Maria', 'Hale', 'female', '1957-08-23', null, { middle: 'Rivera', birth_place: 'San Diego, California', current: 'Portland, Oregon', occupation: 'Physician', alt: 'Maria Rivera (birth name)' }),
  P('luis', 'Luis', 'Rivera', 'male', '1960-04-04', null, { birth_place: 'San Diego, California', current: 'Austin, Texas', occupation: 'Musician' }),
  P('karen', 'Karen', 'Brooks', 'female', '1960', null, { current: 'Tacoma, Washington' }),
  P('linda', 'Linda', 'Hale', 'female', '1965-10-10', null, { middle: 'Park', alt: 'Linda Park (birth name)', current: 'Seattle, Washington' }),
  P('robert', 'Robert', 'Chen', 'male', '1959', null, { current: 'Vancouver, Canada', occupation: 'Doctor' }),
  P('ana', 'Ana', 'Rivera', 'female', '1963', null, { middle: 'Torres', current: 'Austin, Texas' }),
  // Generation 4
  P('james', 'James', 'Hale', 'male', '1982-03-03', null, { current: 'Portland, Oregon', occupation: 'Software engineer', nickname: 'Jamie' }),
  P('emily', 'Emily', 'Martin', 'female', '1985-06-17', null, { middle: 'Hale', current: 'Denver, Colorado', occupation: 'Lawyer', alt: 'Emily Hale (birth name)' }),
  P('michael', 'Michael', 'Hale', 'male', '1990-12-25', null, { current: 'New York, New York', occupation: 'Photographer' }),
  P('kevin', 'Kevin', 'Hale', 'male', '1987', null, { current: 'Tacoma, Washington' }),
  P('daniel', 'Daniel', 'Park', 'male', '1993', null, { current: 'Seattle, Washington' }),
  P('sophie', 'Sophie', 'Hale', 'female', '2000-02-29', null, { current: 'Seattle, Washington', occupation: 'Student' }),
  P('olivia', 'Olivia', 'Chen', 'female', '1988', null, { current: 'Toronto, Canada' }),
  P('ethan', 'Ethan', 'Chen', 'male', '1991', null, { current: 'Vancouver, Canada' }),
  P('carmen', 'Carmen', 'Rivera', 'female', '1990', null, { current: 'Austin, Texas' }),
  P('mateo', 'Mateo', 'Rivera', 'male', '1994', null, { current: 'Austin, Texas', bio: 'Adopted by Luis and Ana in 1996.' }),
  P('priya', 'Priya', 'Hale', 'female', '1984-09-09', null, { middle: 'Nair', alt: 'Priya Nair (birth name)', current: 'Portland, Oregon', occupation: 'Data scientist' }),
  P('lucas', 'Lucas', 'Martin', 'male', '1983', null, { current: 'Denver, Colorado' }),
  // Generation 5
  P('lily', 'Lily', 'Hale', 'female', '2012-05-05', null, { current: 'Portland, Oregon' }),
  P('leo', 'Leo', 'Hale', 'male', '2015-08-19', null, { current: 'Portland, Oregon' }),
  P('grace', 'Grace', 'Martin', 'female', '2014', null, { current: 'Denver, Colorado' }),
];

export const parents = [
  ['william', 'arthur'], ['rose', 'arthur'], ['william', 'henry'], ['rose', 'henry'],
  ['arthur', 'thomas'], ['margaret', 'thomas'], ['arthur', 'david'], ['margaret', 'david'], ['arthur', 'susan'], ['margaret', 'susan'],
  ['henry', 'peter'],
  ['carlos', 'maria'], ['elena', 'maria'], ['carlos', 'luis'], ['elena', 'luis'],
  ['thomas', 'james'], ['maria', 'james'], ['thomas', 'emily'], ['maria', 'emily'], ['thomas', 'michael'], ['maria', 'michael'],
  ['david', 'kevin'], ['karen', 'kevin'], ['david', 'sophie'], ['linda', 'sophie'], ['linda', 'daniel'],
  ['susan', 'olivia'], ['robert', 'olivia'], ['susan', 'ethan'], ['robert', 'ethan'],
  ['luis', 'carmen'], ['ana', 'carmen'], ['luis', 'mateo', 'adoptive'], ['ana', 'mateo', 'adoptive'],
  ['james', 'lily'], ['priya', 'lily'], ['james', 'leo'], ['priya', 'leo'],
  ['emily', 'grace'], ['lucas', 'grace'],
];

export const unions = [
  ['william', 'rose', 'widowed', '1925-06-01', 'York, England'],
  ['arthur', 'margaret', 'widowed', '1953-08-15', 'Salem, Oregon'],
  ['carlos', 'elena', 'widowed', '1955-04-09', 'Seville, Spain'],
  ['thomas', 'maria', 'married', '1980-09-20', 'San Diego, California'],
  ['david', 'karen', 'divorced', '1984-05-12', 'Tacoma, Washington', '1995-03-01'],
  ['david', 'linda', 'married', '1998-07-04', 'Seattle, Washington'],
  ['susan', 'robert', 'married', '1986-10-11', 'Vancouver, Canada'],
  ['luis', 'ana', 'married', '1988-02-14', 'Austin, Texas'],
  ['james', 'priya', 'married', '2010-12-18', 'Portland, Oregon'],
  ['emily', 'lucas', 'married', '2012-06-30', 'Denver, Colorado'],
];

export const events = [
  ['william', 'migration', 'Emigrated from England to Oregon', '1926', 'Portland, Oregon', 'William and Rose crossed the Atlantic and settled near Portland.'],
  ['william', 'milestone', 'Hale family farm founded', '1931', 'Portland, Oregon', ''],
  ['carlos', 'migration', 'Moved from Seville to San Diego', '1956', 'San Diego, California', 'Carlos and Elena opened a small restaurant a year later.'],
  ['thomas', 'education', 'Graduated in architecture', '1977', 'Eugene, Oregon', ''],
  ['maria', 'career', 'Opened family medical practice', '1989', 'Portland, Oregon', ''],
  ['david', 'migration', 'Relocated to Seattle', '1996', 'Seattle, Washington', ''],
  [null, 'milestone', 'First Hale–Rivera family reunion', '2005-07', 'Portland, Oregon', 'Four generations gathered at the old farm.'],
];

