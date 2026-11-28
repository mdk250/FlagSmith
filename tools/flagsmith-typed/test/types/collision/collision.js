// @ts-check
// A typo that matches ANOTHER real flag: checkout_buttons exists in the project, but has no experiment.
// It MUST be a type error; if it is not caught, the unused @ts-expect-error fails the type check.
import { flagsmith } from './flagsmith.gen.js';

// @ts-expect-error
flagsmith.getExperimentFlag('checkout_buttons');
