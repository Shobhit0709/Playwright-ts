import fs from 'node:fs';
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { parseSteps } from '../../utils/steps-parser';
import { splitByBoldLabels } from '../../utils/html-text';

// steps-154917.xml is the exact Azure field value (pasted by the user).
// steps-154916.xml is reconstructed from that sample plus the user's note on steps 3-4 (see its header comment).
const fixture = (name: string) => fs.readFileSync(path.join(__dirname, 'fixtures', name), 'utf8').trim();

test.describe('parseSteps', () => {
  test('decodes the double-escaped steps of 154917', () => {
    const result = parseSteps(fixture('steps-154917.xml'));
    expect(result.warnings).toEqual([]);
    expect(result.steps).toEqual([
      {
        action: 'Login to the Workpulse web application with valid credentials',
        expected: 'The user is logged in successfully and the home screen is displayed',
      },
      {
        action: 'Navigate to Unified Plan > Configuration > Workflows',
        expected: 'The relevant screen opens without errors',
      },
      { action: 'Click New Workflow', expected: 'Creation screen opens' },
      {
        action: 'Leave name blank and click Save',
        expected: 'A required-field validation message is shown and the workflow is not saved',
      },
    ]);
  });

  test('decodes the steps of 154916', () => {
    const result = parseSteps(fixture('steps-154916.xml'));
    expect(result.warnings).toEqual([]);
    expect(result.steps).toHaveLength(4);
    expect(result.steps[1].action).toBe('Navigate to Unified Plan > Configuration > Workflows');
    expect(result.steps[2]).toEqual({
      action: 'Click New Workflow',
      expected: 'Workflow creation screen opens with name, module and form fields',
    });
    expect(result.steps[3]).toEqual({
      action: 'Select module Audit, select form DD_Foodquality, enter the name and save without publishing',
      expected: 'Workflow is saved as Draft, version v1, and listed in the Workflows list',
    });
  });
});

test.describe('splitByBoldLabels', () => {
  test('splits the 154916 description into Prerequisite and Test Data', () => {
    const html =
      '<b>Prerequisite:</b> User has access to Unified Plan configuration. DD_Foodquality audit form exists.<br><b>Test Data:</b> Name: Audit_DD Food Quality - QA; Module: Audit; Form: DD_Foodquality';
    expect(splitByBoldLabels(html)).toEqual([
      { label: 'Prerequisite', text: 'User has access to Unified Plan configuration. DD_Foodquality audit form exists.' },
      { label: 'Test Data', text: 'Name: Audit_DD Food Quality - QA; Module: Audit; Form: DD_Foodquality' },
    ]);
  });

  test('splits the 154917 description into Prerequisite and Test Data', () => {
    const html =
      '<b>Prerequisite:</b> User has access to Unified Plan configuration. DD_Foodquality audit form exists.<br><b>Test Data:</b> Name: (blank)';
    expect(splitByBoldLabels(html)).toEqual([
      { label: 'Prerequisite', text: 'User has access to Unified Plan configuration. DD_Foodquality audit form exists.' },
      { label: 'Test Data', text: 'Name: (blank)' },
    ]);
  });
});
