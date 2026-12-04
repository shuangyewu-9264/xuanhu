/* N7 三级病的自然接诊负荷。 */
(function (root) {
'use strict';

const commonJsEmergencyCases = typeof module !== 'undefined' && module.exports ? require('./emergency-cases.js') : null;

function applyCriticalPresentation(init, mainId, extent) {
  const emergencyCases = commonJsEmergencyCases || root.EMERGENCY_CASES;
  switch (mainId) {
    case 'aorticDissection':
      init.aorticDissectionLoad += 0.32 + 0.06 * extent;
      // 首帧沿用 A 型病程的夹层负荷与心包压塞关系。
      init.tamponade = emergencyCases.aorticTamponadeForLoad(init.aorticDissectionLoad);
      break;
    case 'aorticDissectionB':
      init.aorticDissectionLoad += 0.22 + 0.12 * extent;
      // B 型加重远端灌注不足，首帧与后续病程使用同一关系。
      init.aorticLegMalperfusion = emergencyCases.aorticLegMalperfusionForLoad(init.aorticDissectionLoad);
      init.lac += 0.35 + 0.45 * extent;
      break;
    case 'amnioticFluidEmbolism': {
      // 保留各亚型的心肺恶化窗口。极危型只小幅降低入院凝血储备。
      const severe = init.afeSeverity > 1;
      init.fibrinogen -= severe ? 0.15 + 0.15 * extent : 0.25 + 0.25 * extent;
      init.plt -= Math.round(severe ? 10 + 10 * extent : 20 + 10 * extent);
      break;
    }
    case 'bacterialMeningitis':
      init.infection += 0.12 + 0.08 * extent;
      init.meningealInflammation = init.infection;
      init.mod.gcs = -Math.round(4 * (init.infection - 0.20));
      init.gcs = 15 + init.mod.gcs;
      break;
  }
}

const API = { applyCriticalPresentation };
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.N7_CRITICAL_PRESENTATIONS = API;
})(typeof globalThis !== 'undefined' ? globalThis : this);
