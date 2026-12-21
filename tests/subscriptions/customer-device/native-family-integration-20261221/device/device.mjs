import {Capacitor,registerPlugin} from '@capacitor/core';
import {bindDeviceUI} from './ui-controller.mjs';
const plugin=registerPlugin('SandboxFamilyQualification');
bindDeviceUI(document,Capacitor.getPlatform()==='ios'&&Capacitor.isPluginAvailable('SandboxFamilyQualification')?plugin:null);
