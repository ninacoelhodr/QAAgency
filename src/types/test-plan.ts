export interface FlowStep {
  action: 'navigate' | 'click' | 'fill' | 'verify' | 'wait' | 'select' | 'hover';
  selector?: string;
  value?: string;
  to?: string;
  condition?: string;
  description: string;
}

export interface Assertion {
  type: 'visible' | 'text' | 'url' | 'count' | 'value' | 'network';
  target?: string;
  expected?: string | number | boolean;
  description: string;
}

export interface TestCase {
  id: string;
  name: string;
  description: string;
  priority: 'critical' | 'important' | 'nice-to-have';
  steps: FlowStep[];
  assertions: Assertion[];
  tags: string[];
  requiresAuth: boolean;
}

export interface APITestCase {
  id: string;
  name: string;
  endpoint: string;
  method: string;
  description: string;
  requestBody?: Record<string, unknown>;
  expectedStatus: number;
  expectedSchema?: Record<string, unknown>;
  tags: string[];
}

export interface TestPlan {
  siteUrl: string;
  siteType: string;
  summary: string;
  generatedAt: string;
  criticalFlows: TestCase[];
  regressionTests: TestCase[];
  apiTests: APITestCase[];
  estimatedCoverage: number;
}
