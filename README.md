# My Vaccine Visit

**Open the app:** https://rediet2-mid.github.io/my-vaccine-visit/  
**Source code:** https://github.com/Rediet2-Mid/my-vaccine-visit

A patient-facing SMART on FHIR app. It helps patients prepare for a vaccine appointment by bringing their vaccines, allergies, medicines and conditions together, showing what is missing, and letting them share a summary by QR code.

> Demo only. It uses synthetic patients and must not be used for real care.

## Launch instructions

You do not need an account, a password or any settings. Everything is already set in the app.

1. Open https://rediet2-mid.github.io/my-vaccine-visit/
2. Click **Sign in and get my record**. You go to the SMART Health IT R4 sandbox (`launch.smarthealthit.org`). The launch mode is **Patient Standalone Launch**, already selected by the app.
3. The test patient, **Mr. Bret Abdul Hayes**, is already selected. Click **Login**. The password is already filled in, so leave it as it is.
4. Click **Approve** to give the app read-only access.
5. You return to the app. A successful launch shows the patient's name and birth date in a green box, then **Check before your visit** and four record sections. Under Vaccines, you should see influenza, Td and COVID-19 records.
6. To confirm that it works, open **Connection details** near the bottom to see the permissions the server granted. Then click **Create QR code** and **Open what the clinic will see**.

## Requirement 1: Working app and clear purpose

- **Who it is for:** patients who have a vaccine appointment.
- **Problem:** clinics ask patients for the same history on a form, and patients may not know what is missing from their record.
- **What they can do:** review their record, see the gaps to raise with the provider, and share a summary by QR code.

**What I changed from the [starter app](https://github.com/samoanGuy7/Smart-App)**

| Starter app | This app |
| --- | --- |
| General patient summary | Built for one task: getting ready for a vaccine visit |
| Lists every immunization separately, without dates | Groups repeat vaccines and shows every recorded date |
| Shows "None recorded" even when a request failed | Says whether nothing was found, the request failed, or permission was not granted |
| No list of gaps | "Check before your visit" lists each gap |
| Current and past items mixed together | Past, stopped, resolved and ruled-out items are kept apart |
| Shares every condition entry | Keeps personal notes, such as housing or a criminal record, out of the QR code |
| Loads up to 20 records of each type | Loads up to 500 of each type and says if the list may be incomplete |
| Also asks for observations and user identity | Asks only for the permissions this app uses |

## Requirement 2: FHIR data retrieval and use

**Sandbox:** SMART Health IT, FHIR R4.

| Resource | Request | How the app uses it |
| --- | --- | --- |
| Patient | `GET Patient/{id}` | Name and birth date |
| Immunization | `GET Immunization?patient={id}&_count=100` | Vaccine history with dates |
| AllergyIntolerance | `GET AllergyIntolerance?patient={id}&_count=100` | Allergies and reactions |
| MedicationRequest | `GET MedicationRequest?patient={id}&_count=100` | Prescribed medicines |
| Condition | `GET Condition?patient={id}&_count=100` | Health conditions |

**How they relate:** the other four resources each point to one Patient. `{id}` is the patient chosen at sign-in, which the server returns with the access token. The app uses that id in every search, so all records belong to the same person.

The code is in `loadRecord()` and `loadSection()` in `app.js`. If the server splits a long list into pages, the app follows the "next" links for up to five pages.

## Requirement 3: SMART workflow and settings

| Setting | Value |
| --- | --- |
| Launch type | Patient standalone. The patient opens the app directly, not from inside an EHR. |
| FHIR server (`iss`) | `https://launch.smarthealthit.org/v/r4/sim/{options}/fhir`. `{options}` is a coded list of sandbox settings made in `launch.html`. |
| Client ID | `my_web_app`. A public name for the app, not a secret. |
| Redirect URI | `https://rediet2-mid.github.io/my-vaccine-visit/index.html` |
| Library | `fhirclient` 3.0.1 |

**Scopes**

| Scope | Why the app needs it |
| --- | --- |
| `launch/patient` | To be told which patient was chosen |
| `patient/Patient.read` | Name and birth date |
| `patient/Immunization.read` | Vaccine history |
| `patient/AllergyIntolerance.read` | Allergies |
| `patient/Condition.read` | Conditions |
| `patient/MedicationRequest.read` | Prescribed medicines |

A server can grant fewer scopes than an app asks for. The app checks the granted list and says so if it was not given a permission.

**What happens, in order**

1. `launch.html` calls `FHIR.oauth2.authorize()`. The library reads the server's SMART configuration at `{iss}/.well-known/smart-configuration` to find its sign-in and token addresses.
2. The browser goes to the sandbox. The patient is chosen and approves access.
3. The sandbox sends the browser back to the redirect URI with a one-time **authorization code**. On a real server, this address must match the registered one, so that codes are not sent to another site.
4. `index.html` loads `app.js`, which calls `FHIR.oauth2.ready()`. The library exchanges the code for an **access token**. It uses PKCE, a one-time proof that the app finishing sign-in is the one that started it.
5. The token response includes the patient's id. The library adds the token to each FHIR request.

## Requirement 4: Accurate and understandable information

| Situation | What the patient sees |
| --- | --- |
| Server has no records | "No allergy records were found. This does not mean you have none." |
| Request failed | "We could not load your allergy records. This does not mean you have none." |
| Permission not granted | "This app was not given permission to see your allergy records." |
| Very long list | "This list is long and may not be complete." |
| A detail is missing | "date not recorded", "reaction: not recorded" |

- Each gap is repeated in **Check before your visit** and in the shared summary.
- Records marked `entered-in-error` are left out.
- Partial dates are shown as recorded. For example, `2015` stays "2015".
- A prescription does not prove that the patient is taking the medicine, so the app labels it "Prescription".

## Requirement 5: Responsible development

**Sharing only what is needed:** the sandbox stores personal notes, such as housing, work or a criminal record, as conditions. The app shows these to the patient but leaves them out of the QR code. The clinic is told that some notes were left out, not what they are.

**Synthetic data:** all patients come from the SMART Health IT sandbox and are not real people.

**Secrets:** this is a public client, so it has no client secret. The access token stays in the browser tab's session storage and is cleared on sign-out. It is never shown on the page, saved in this repository or included in the QR code. The app only reads FHIR data.

**Limitations**

- It does not decide which vaccines a patient needs or whether a vaccine is safe for them.
- It only knows what this one sandbox returns, not records from other clinics or pharmacies.
- It recognizes personal notes by the label "(finding)" at the end of the name. This also leaves out a few health findings, such as body mass index, and could miss notes that are labelled another way.
- It groups vaccines by recorded name, so the same vaccine under two names appears twice.
- The shared summary follows the layout of an International Patient Summary but has not been validated against the IPS guide.
- The QR code depends on a public demo server. The link has no passcode and the app cannot cancel it.
- It opens one fixed test patient. The sandbox is shared, and other people add and change its patients, so a fixed one keeps the demo reliable.
- It has been used only with the SMART Health IT sandbox.

**Planned improvement:** the app only reads records today. Next, I would like clinics to record a baby's vaccines from birth, so parents can see them in the app and the child still has that history as an adult. This would need permission to write records and a way for a parent to act for a child.

## Requirement 6: Kill the Clipboard feature

**What it shares:** the patient's name, birth date and other details in their Patient record, plus their vaccines, allergies, medicines and conditions, with any gaps stated. Personal notes are left out.

**How it works**

1. The app arranges the records into one FHIR document, laid out like an International Patient Summary.
2. It encrypts the document in the browser with a new key.
3. It stores the encrypted file on a public demo server (`api.vaxx.link`).
4. It makes a SMART Health Link holding the file's address and the key, and shows it as a QR code.
5. The clinic scans the code. A viewer (`viewer.tcpdev.org`) gets the file, unlocks it and shows the summary.

**How it reduces repeated entry:** the clinic can open the patient's history instead of asking them to write it out again.

**Works now:** creating the summary, link and QR code. **Planned:** a passcode, an expiry date, and importing the summary into a clinic's own system.

The health link code comes from the starter app. I changed what goes into the summary and how missing information is carried into it.

## Files

| File | Purpose |
| --- | --- |
| `launch.html` | Starts sign-in |
| `index.html` | The page the patient sees, and the redirect URI |
| `app.js` | Finishes sign-in, loads records, shows them, makes the QR code |
| `style.css` | Colours and layout |

`health.html`, `launch/` and `prompts/` come from the starter app and are not used here.

## Credits

Built from the HL7 Break the Code starter app by samoanGuy7, with help from an AI assistant (Claude).
