// Disposable fixture. Reuse reviewed schema packets without relaxing their
// checks. Install after the three synthetic accounts, before any login.
import {buildPersonalExportSchema,purpose as personal} from '../../../scripts/assemble-staging-personal-export.mjs';
import {buildPushExportSchema,purpose as push} from '../../../scripts/assemble-staging-push-export.mjs';
import {buildBillingExportSchema,purpose as billing} from '../../../scripts/assemble-staging-billing-export.mjs';
import {buildCommunityExportSchema,purpose as community} from '../../../scripts/assemble-staging-community-export.mjs';
import {buildFormerHouseholdExportSchema,purpose as former} from '../../../scripts/assemble-staging-former-household-export.mjs';
import {additiveBody as preferences} from '../communication-preferences/prepare.mjs';
import {additiveBody as history} from '../email-history/prepare.mjs';
export function extendedFixture(){
 return [[personal,buildPersonalExportSchema().body],[push,buildPushExportSchema().body],
  [billing,buildBillingExportSchema().body],[community,buildCommunityExportSchema().body],
  [former,buildFormerHouseholdExportSchema().body],['a17-communication-preferences-v1',preferences()],
  ['a17-email-history-v1',history()]];
}
