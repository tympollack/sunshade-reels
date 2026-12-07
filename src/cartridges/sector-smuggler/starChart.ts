import { clamp, hashFloat, round2 } from '../../shared/deterministic';
import type { StarChart, StarEdge, StarNode, StarNodeType } from './types';

const INNER_TYPES: readonly StarNodeType[] = ['customs', 'salvage', 'syndicate', 'nebula', 'heist'];

function typeProfile(type: StarNodeType, seed: string, id: string): Pick<StarNode, 'risk' | 'reward' | 'tetherCost'> {
  const jitter = hashFloat(seed, `${id}:risk-jitter`) * 0.12;
  switch (type) {
    case 'customs':
      return { risk: round2(0.34 + jitter), reward: 90, tetherCost: 16 };
    case 'salvage':
      return { risk: round2(0.18 + jitter), reward: 150, tetherCost: 11 };
    case 'syndicate':
      return { risk: round2(0.28 + jitter), reward: 190, tetherCost: 14 };
    case 'nebula':
      return { risk: round2(0.42 + jitter), reward: 120, tetherCost: 20 };
    case 'heist':
      return { risk: round2(0.48 + jitter), reward: 280, tetherCost: 24 };
    default:
      return { risk: 0, reward: 0, tetherCost: 0 };
  }
}

function distributeInterior(count: number): number[] {
  const interior = count - 2;
  const sizes = [0, 0, 0];
  for (let i = 0; i < interior; i++) {
    sizes[i % 3] += 1;
  }
  return sizes;
}

export function generateStarChart(seed: string): StarChart {
  if (!seed.trim()) throw new Error('generateStarChart requires a non-empty seed.');
  const nodeCount = 7 + Math.floor(hashFloat(seed, 'node-count') * 3);
  const layerSizes = distributeInterior(nodeCount);
  const nodes: StarNode[] = [];
  const layers: StarNode[][] = [];

  const start: StarNode = {
    id: 'node-start',
    index: 0,
    layer: 0,
    type: 'start',
    x: 0.06,
    y: 0.5,
    risk: 0,
    reward: 0,
    tetherCost: 0,
  };
  nodes.push(start);
  layers.push([start]);

  let index = 1;
  for (let layer = 0; layer < 3; layer++) {
    const layerNodes: StarNode[] = [];
    for (let lane = 0; lane < layerSizes[layer]; lane++) {
      const id = `node-${index}`;
      const type = INNER_TYPES[Math.floor(hashFloat(seed, `${id}:type`) * INNER_TYPES.length)];
      const laneCenter = (lane + 1) / (layerSizes[layer] + 1);
      const y = clamp(laneCenter + (hashFloat(seed, `${id}:y`) - 0.5) * 0.16, 0.12, 0.88);
      const x = 0.24 + layer * 0.22 + (hashFloat(seed, `${id}:x`) - 0.5) * 0.055;
      layerNodes.push({
        id,
        index,
        layer: layer + 1,
        type,
        x: round2(x),
        y: round2(y),
        ...typeProfile(type, seed, id),
      });
      index += 1;
    }
    nodes.push(...layerNodes);
    layers.push(layerNodes);
  }

  const extraction: StarNode = {
    id: 'node-extraction',
    index,
    layer: 4,
    type: 'extraction',
    x: 0.94,
    y: 0.5,
    risk: 0,
    reward: 220,
    tetherCost: 0,
  };
  nodes.push(extraction);
  layers.push([extraction]);

  const edges: StarEdge[] = [];
  const edgeKey = new Set<string>();
  const addEdge = (from: StarNode, to: StarNode) => {
    const key = `${from.id}->${to.id}`;
    if (edgeKey.has(key) || from.id === to.id) return;
    edgeKey.add(key);
    edges.push({
      from: from.id,
      to: to.id,
      risk: round2(clamp((from.risk + to.risk) / 2 + hashFloat(seed, `${key}:edge-risk`) * 0.08, 0, 0.85)),
    });
  };

  for (let layer = 0; layer < layers.length - 1; layer++) {
    const current = layers[layer];
    const next = layers[layer + 1];
    const sortedNext = [...next].sort((a, b) => a.y - b.y);
    for (const node of current) {
      const nearest = [...sortedNext].sort((a, b) => Math.abs(a.y - node.y) - Math.abs(b.y - node.y));
      addEdge(node, nearest[0]);
      const branchCount = 1 + Math.floor(hashFloat(seed, `${node.id}:branch-count`) * 2);
      if (branchCount > 1 && nearest[1]) addEdge(node, nearest[1]);
    }
    for (const target of next) {
      if (!edges.some((edge) => edge.to === target.id)) {
        const nearestSource = [...current].sort((a, b) => Math.abs(a.y - target.y) - Math.abs(b.y - target.y))[0];
        addEdge(nearestSource, target);
      }
    }
  }

  const chart: StarChart = {
    seed,
    nodeCount,
    nodes,
    edges,
    startNodeId: start.id,
    extractionNodeId: extraction.id,
  };
  const violations = validateStarChart(chart);
  if (violations.length > 0) {
    throw new Error(`Generated invalid star chart: ${violations.join('; ')}`);
  }
  return chart;
}

export function nodeById(chart: StarChart, nodeId: string): StarNode {
  const node = chart.nodes.find((n) => n.id === nodeId);
  if (!node) throw new Error(`Unknown star-chart node "${nodeId}".`);
  return node;
}

export function outgoingEdges(chart: StarChart, nodeId: string): StarEdge[] {
  return chart.edges.filter((edge) => edge.from === nodeId);
}

export function validateStarChart(chart: StarChart): string[] {
  const violations: string[] = [];
  if (chart.nodeCount < 7 || chart.nodeCount > 9) violations.push('chart must contain 7-9 nodes');
  if (chart.nodes.length !== chart.nodeCount) violations.push('nodeCount does not match nodes length');
  if (!chart.nodes.some((n) => n.type === 'start')) violations.push('missing start node');
  if (!chart.nodes.some((n) => n.type === 'extraction')) violations.push('missing extraction node');
  for (const edge of chart.edges) {
    const from = nodeById(chart, edge.from);
    const to = nodeById(chart, edge.to);
    if (to.layer <= from.layer) violations.push(`edge ${edge.from}->${edge.to} is not forward-branching`);
  }
  const reachable = new Set<string>([chart.startNodeId]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const edge of chart.edges) {
      if (reachable.has(edge.from) && !reachable.has(edge.to)) {
        reachable.add(edge.to);
        changed = true;
      }
    }
  }
  for (const node of chart.nodes) {
    if (!reachable.has(node.id)) violations.push(`node ${node.id} is unreachable`);
  }
  if (!reachable.has(chart.extractionNodeId)) violations.push('extraction is unreachable');
  if (!chart.nodes.some((node) => outgoingEdges(chart, node.id).length >= 2)) {
    violations.push('chart must contain at least one branching node');
  }
  return violations;
}
