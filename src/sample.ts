import type { FamilyTree, Gender, PartnerLink, PartnerType, Person } from './types';

/**
 * A fictional four-generation family: the Whitcombes of Yorkshire and the
 * Kowalczyks of Gdańsk, joined when David Whitcombe married Anna Kowalczyk.
 * Susan Whitcombe divorced and remarried, so Liam and Priya are half-siblings.
 */
export function sampleTree(): FamilyTree {
  const people: Record<string, Person> = {};
  const parentChild: FamilyTree['parentChild'] = [];
  const partners: PartnerLink[] = [];

  const add = (
    id: string,
    firstName: string,
    lastName: string,
    gender: Gender,
    birthDate: string,
    birthPlace: string,
    death?: [string, string],
    extra: Partial<Person> = {},
  ) => {
    people[id] = {
      id,
      firstName,
      lastName,
      gender,
      birthDate,
      birthPlace,
      living: !death,
      ...(death ? { deathDate: death[0], deathPlace: death[1] } : {}),
      ...extra,
    };
  };
  const kids = (parents: string[], ...children: string[]) => {
    for (const c of children) for (const p of parents) parentChild.push({ parentId: p, childId: c });
  };
  const couple = (id: string, a: string, b: string, type: PartnerType, startDate?: string, endDate?: string) => {
    partners.push({ id, a, b, type, ...(startDate ? { startDate } : {}), ...(endDate ? { endDate } : {}) });
  };

  // Generation 1
  add('harold', 'Harold', 'Whitcombe', 'male', '1928-03-11', 'Halifax, England', ['2004-11-02', 'Harrogate, England'], {
    notes: 'Signalman on the Leeds–Settle line for 31 years. Kept racing pigeons.',
  });
  add('edith', 'Edith', 'Whitcombe', 'female', '1931-07-24', 'Skipton, England', ['2019-01-15', 'Harrogate, England'], {
    maidenName: 'Marsh',
    notes: 'Taught infants’ school in Knaresborough. Famous for her parkin.',
  });
  add('tomasz', 'Tomasz', 'Kowalczyk', 'male', '1930-02-02', 'Gdańsk, Poland', ['1998-06-30', 'Bradford, England'], {
    notes: 'Shipwright. Emigrated to Bradford in 1956.',
  });
  add('irena', 'Irena', 'Kowalczyk', 'female', '1933-09-18', 'Sopot, Poland', ['2015-03-04', 'Bradford, England'], {
    maidenName: 'Nowak',
  });
  couple('u_he', 'harold', 'edith', 'married', '1952-06-14');
  couple('u_ti', 'tomasz', 'irena', 'married', '1955-08-20');

  // Generation 2
  add('peggy', 'Margaret', 'Whitcombe', 'female', '1954-04-09', 'Harrogate, England', undefined, {
    residence: 'Harrogate, England',
    notes: 'Known as Peggy. Retired librarian; keeps the family photo albums.',
  });
  add('david', 'David', 'Whitcombe', 'male', '1957-01-30', 'Harrogate, England', undefined, { residence: 'Leeds, England' });
  add('susan', 'Susan', 'Mehta', 'female', '1961-10-05', 'Harrogate, England', undefined, { maidenName: 'Whitcombe', residence: 'Leicester, England' });
  kids(['harold', 'edith'], 'peggy', 'david', 'susan');

  add('anna', 'Anna', 'Whitcombe', 'female', '1958-12-12', 'Bradford, England', undefined, { maidenName: 'Kowalczyk', residence: 'Leeds, England' });
  add('piotr', 'Piotr', 'Kowalczyk', 'male', '1962-05-21', 'Bradford, England', ['2020-11-08', 'Leeds, England']);
  kids(['tomasz', 'irena'], 'anna', 'piotr');

  add('gary', 'Gary', 'Holt', 'male', '1959-08-14', 'Doncaster, England');
  add('raj', 'Raj', 'Mehta', 'male', '1960-02-27', 'Leicester, England');
  add('claire', 'Claire', 'Kowalczyk', 'female', '1964-03-03', 'York, England', undefined, { maidenName: 'Dunn' });

  couple('u_da', 'david', 'anna', 'married', '1982-09-04');
  couple('u_sg', 'gary', 'susan', 'divorced', '1983-05-28', '1990-02-16');
  couple('u_sr', 'susan', 'raj', 'married', '1994-07-09');
  couple('u_pc', 'piotr', 'claire', 'married', '1988-10-01');

  // Generation 3
  add('emily', 'Emily', 'Okoye', 'female', '1984-06-17', 'Leeds, England', undefined, {
    maidenName: 'Whitcombe',
    residence: 'Manchester, England',
    notes: 'Paediatric nurse. Started this family tree in 2021.',
  });
  add('james', 'James', 'Whitcombe', 'male', '1987-11-23', 'Leeds, England', undefined, { residence: 'Lyon, France' });
  kids(['david', 'anna'], 'emily', 'james');
  add('liam', 'Liam', 'Holt', 'male', '1985-02-08', 'Harrogate, England');
  kids(['gary', 'susan'], 'liam');
  add('priya', 'Priya', 'Mehta', 'female', '1996-04-30', 'Leicester, England');
  kids(['susan', 'raj'], 'priya');
  add('marek', 'Marek', 'Kowalczyk', 'male', '1990-09-12', 'York, England');
  kids(['piotr', 'claire'], 'marek');

  add('daniel', 'Daniel', 'Okoye', 'male', '1983-01-19', 'Manchester, England');
  add('sophie', 'Sophie', 'Laurent', 'female', '1988-07-02', 'Lyon, France', undefined, { residence: 'Lyon, France' });
  couple('u_ed', 'emily', 'daniel', 'married', '2010-08-21');
  couple('u_js', 'james', 'sophie', 'partner', '2016');

  // Generation 4
  add('ava', 'Ava', 'Okoye', 'female', '2012-03-15', 'Leeds, England');
  add('noah', 'Noah', 'Okoye', 'male', '2015-10-01', 'Leeds, England');
  kids(['emily', 'daniel'], 'ava', 'noah');
  add('theo', 'Theo', 'Whitcombe', 'male', '2019-12-24', 'Leeds, England');
  kids(['james', 'sophie'], 'theo');

  return { version: 1, people, parentChild, partners, homeId: 'emily' };
}
