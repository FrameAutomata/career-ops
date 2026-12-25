// visa_filter and country_eligibility_filter phrases must match across no-break
// spaces, tabs and doubled spaces, but not across a line break. Lever and Ashby
// hand their plain-text description over unchanged, so "visa\u00a0sponsorship"
// missed a phrase written with a normal space.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildCountryEligibilityFilter, buildVisaFilter, countryEligibilityText, visaFilterText } from '../scan.mjs';
import lever from '../providers/lever.mjs';

const NBSP = '\u00a0';
const GAPS = [NBSP, '  ', '\t', '\u202f'];
const LINE_BREAKS = ['\n', '\r\n', '\n\n', ` ${NBSP}\n `];

const COUNTRY = {
  exclusionary: ['must be located in the united states'],
  inclusive: ['united states or canada'],
};

test('visa_filter: a refusal split by any spacing rejects the posting', () => {
  const accepts = buildVisaFilter({ enabled: true });
  for (const gap of GAPS) {
    assert.equal(accepts(`We are unable to offer visa${gap}sponsorship.`), false, JSON.stringify(gap));
  }
});

test('visa_filter: require_mention keeps an offer split by any spacing', () => {
  const accepts = buildVisaFilter({ enabled: true, require_mention: true });
  for (const gap of GAPS) {
    assert.equal(accepts(`We offer visa${gap}sponsorship.`), true, JSON.stringify(gap));
    assert.equal(accepts(`We are unable to offer visa${gap}sponsorship.`), false, JSON.stringify(gap));
  }
});

test('visa_filter: an answer on one line does not negate the next line', () => {
  const lenient = buildVisaFilter({ enabled: true });
  const strict = buildVisaFilter({ enabled: true, require_mention: true });
  for (const br of LINE_BREAKS) {
    for (const question of ['Remote: No', 'Security clearance required: No']) {
      const text = `${question}${br}Visa sponsorship: Yes, we sponsor visas`;
      assert.equal(lenient(text), true, JSON.stringify(text));
      assert.equal(strict(text), true, JSON.stringify(text));
    }
  }
});

test('visa_filter: keywords typed with a no-break or doubled space match plain text', () => {
  const accepts = buildVisaFilter({
    enabled: true,
    require_mention: true,
    positive: [`relocation${NBSP}visa`],
    negative: ['local  applicants only'],
  });
  assert.equal(accepts('A relocation visa is included.'), true);
  assert.equal(accepts('A relocation visa is included. Local applicants only.'), false);
});

test('visa_filter: text without the phrase is judged as before', () => {
  const lenient = buildVisaFilter({ enabled: true });
  const strict = buildVisaFilter({ enabled: true, require_mention: true });
  // Whitespace folds to one space, never to nothing: joined words stay another word.
  const joined = 'We are unable to offer visasponsorship.';
  const unrelated = `Own the${NBSP}billing\nservice.`;
  for (const text of [joined, unrelated]) {
    assert.equal(lenient(text), true, text);
    assert.equal(strict(text), false, text);
  }
  // Whitespace alone is still no description.
  assert.equal(lenient(`${NBSP}\n `), true);
  assert.equal(strict(`${NBSP}\n `), false);
});

test('country_eligibility_filter: an exclusionary phrase split by any spacing rejects', () => {
  const accepts = buildCountryEligibilityFilter(COUNTRY, 'Germany');
  for (const gap of GAPS) {
    assert.equal(accepts(`Must be located in the United${gap}States.`), false, JSON.stringify(gap));
  }
});

test('country_eligibility_filter: an inclusive phrase split by any spacing passes', () => {
  const accepts = buildCountryEligibilityFilter(COUNTRY, 'Germany');
  for (const gap of GAPS) {
    const text = `Must be located in the United States. Open to the United States${gap}or Canada.`;
    assert.equal(accepts(text), true, JSON.stringify(gap));
  }
});

test('country_eligibility_filter: keywords typed with a no-break or doubled space match plain text', () => {
  const accepts = buildCountryEligibilityFilter({
    exclusionary: [`us-based${NBSP}candidates only`],
    inclusive: ['north  america'],
  }, 'Germany');
  assert.equal(accepts('US-based candidates only.'), false);
  assert.equal(accepts('US-based candidates only, or anywhere in North America.'), true);
});

test('country_eligibility_filter: the candidate country matches across whitespace on either side', () => {
  const restricted = 'Must be located in the United States';
  for (const gap of GAPS) {
    const plainProfile = buildCountryEligibilityFilter(COUNTRY, 'New Zealand');
    assert.equal(plainProfile(`${restricted} or New${gap}Zealand.`), true, JSON.stringify(gap));
  }
  const nbspProfile = buildCountryEligibilityFilter(COUNTRY, `New${NBSP}Zealand`);
  assert.equal(nbspProfile(`${restricted} or New Zealand.`), true);
  assert.equal(nbspProfile(`${restricted}.`), false);
  // A US candidate is never excluded by a US-only phrase, however the profile spells it.
  assert.equal(buildCountryEligibilityFilter(COUNTRY, `United${NBSP}States`)(`${restricted}.`), true);
});

test('country_eligibility_filter: a phrase does not form across a line break', () => {
  const accepts = buildCountryEligibilityFilter({ exclusionary: ['candidates only'], inclusive: [] }, 'Germany');
  for (const br of LINE_BREAKS) {
    assert.equal(accepts(`We welcome all candidates${br}Only shortlisted applicants hear back.`), true, JSON.stringify(br));
  }
});

test('country_eligibility_filter: text without the phrase still passes', () => {
  const accepts = buildCountryEligibilityFilter(COUNTRY, 'Germany');
  assert.equal(accepts(`Our main office is in the United${NBSP}States.`), true);
  assert.equal(accepts('Must be located in the UnitedStates.'), true);
  assert.equal(accepts(`${NBSP}\n `), true);
});

test('both filters read a Lever description that carries no-break spaces', async () => {
  const posting = (id, descriptionPlain) => ({
    text: 'Engineer',
    hostedUrl: `https://jobs.lever.co/fictional-labs/${id}`,
    categories: { location: 'Remote' },
    descriptionPlain,
  });
  const jobs = await lever.fetch(
    { name: 'Fictional Labs', careers_url: 'https://jobs.lever.co/fictional-labs' },
    {
      fetchJson: async () => [
        posting('refuses', `We are unable to offer visa${NBSP}sponsorship.`),
        posting('sponsors', `We offer visa${NBSP}sponsorship.`),
        posting('us-only', `Must be located in the United${NBSP}States.`),
      ],
    },
  );
  const kept = (accepts) => jobs.filter(accepts).map((job) => job.url.split('/').at(-1));

  const lenient = buildVisaFilter({ enabled: true });
  const strict = buildVisaFilter({ enabled: true, require_mention: true });
  const country = buildCountryEligibilityFilter(COUNTRY, 'Germany');
  assert.deepEqual(kept((job) => lenient(visaFilterText(job))), ['sponsors', 'us-only']);
  assert.deepEqual(kept((job) => strict(visaFilterText(job))), ['sponsors']);
  assert.deepEqual(kept((job) => country(countryEligibilityText(job))), ['refuses', 'sponsors']);
});
