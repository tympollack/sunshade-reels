import { nodeById } from './starChart';
import type { SmugglerState, StarChart, StarNodeType } from './types';

export interface VectorScene {
  width: number;
  height: number;
  edgeVertices: Float32Array;
  nodeVertices: Float32Array;
  labels: Array<{ text: string; x: number; y: number }>;
}

const NODE_COLORS: Record<StarNodeType, [number, number, number, number]> = {
  start: [0.3, 0.95, 0.75, 1],
  customs: [1, 0.72, 0.2, 1],
  salvage: [0.3, 0.75, 1, 1],
  syndicate: [0.92, 0.34, 1, 1],
  nebula: [0.55, 0.45, 1, 1],
  heist: [1, 0.25, 0.36, 1],
  extraction: [0.45, 1, 0.3, 1],
};

function clipX(x: number): number {
  return x * 2 - 1;
}

function clipY(y: number): number {
  return 1 - y * 2;
}

function pushVertex(target: number[], x: number, y: number, color: readonly [number, number, number, number]): void {
  target.push(clipX(x), clipY(y), color[0], color[1], color[2], color[3]);
}

export function buildStarChartVectorScene(chart: StarChart, state?: SmugglerState, width = 960, height = 540): VectorScene {
  const edgeVertices: number[] = [];
  const nodeVertices: number[] = [];
  const labels: VectorScene['labels'] = [];
  const activeNodeId = state?.nodeId;
  const visited = new Set(state?.visitedNodeIds ?? []);

  for (const edge of chart.edges) {
    const from = nodeById(chart, edge.from);
    const to = nodeById(chart, edge.to);
    const heat = Math.min(1, edge.risk);
    const color: [number, number, number, number] = visited.has(edge.from) && visited.has(edge.to)
      ? [0.25, 0.95, 0.75, 0.95]
      : [0.2 + heat * 0.55, 0.35, 0.55 + heat * 0.25, 0.72];
    pushVertex(edgeVertices, from.x, from.y, color);
    pushVertex(edgeVertices, to.x, to.y, color);
  }

  for (const node of chart.nodes) {
    const base = NODE_COLORS[node.type];
    const activeBoost = node.id === activeNodeId ? 0.35 : 0;
    const color: [number, number, number, number] = [
      Math.min(1, base[0] + activeBoost),
      Math.min(1, base[1] + activeBoost),
      Math.min(1, base[2] + activeBoost),
      visited.has(node.id) || node.id === activeNodeId ? 1 : 0.78,
    ];
    pushVertex(nodeVertices, node.x, node.y, color);
    labels.push({ text: node.type.toUpperCase(), x: node.x * width, y: node.y * height - 12 });
  }

  return {
    width,
    height,
    edgeVertices: new Float32Array(edgeVertices),
    nodeVertices: new Float32Array(nodeVertices),
    labels,
  };
}

const VERTEX_SHADER = `
attribute vec2 a_position;
attribute vec4 a_color;
varying vec4 v_color;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
  gl_PointSize = 8.0;
  v_color = a_color;
}
`;

const FRAGMENT_SHADER = `
precision mediump float;
varying vec4 v_color;
void main() {
  gl_FragColor = v_color;
}
`;

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('Unable to allocate WebGL shader.');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const message = gl.getShaderInfoLog(shader) ?? 'unknown shader compile error';
    gl.deleteShader(shader);
    throw new Error(message);
  }
  return shader;
}

export class WebGlVectorReelRenderer {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGLRenderingContext;
  private readonly program: WebGLProgram;
  private readonly positionLocation: number;
  private readonly colorLocation: number;
  private readonly buffer: WebGLBuffer;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
    if (!gl) throw new Error('WebGL is unavailable in this browser.');
    this.gl = gl;
    const vertex = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER);
    const fragment = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER);
    const program = gl.createProgram();
    if (!program) throw new Error('Unable to allocate WebGL program.');
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getProgramInfoLog(program) ?? 'unknown WebGL link error');
    }
    this.program = program;
    this.positionLocation = gl.getAttribLocation(program, 'a_position');
    this.colorLocation = gl.getAttribLocation(program, 'a_color');
    const buffer = gl.createBuffer();
    if (!buffer) throw new Error('Unable to allocate WebGL buffer.');
    this.buffer = buffer;
  }

  render(scene: VectorScene): void {
    const { gl } = this;
    if (this.canvas.width !== scene.width) this.canvas.width = scene.width;
    if (this.canvas.height !== scene.height) this.canvas.height = scene.height;
    gl.viewport(0, 0, scene.width, scene.height);
    gl.clearColor(0.015, 0.025, 0.055, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.program);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);

    this.drawArray(scene.edgeVertices, gl.LINES, 2);
    this.drawArray(scene.nodeVertices, gl.POINTS, 5);
  }

  private drawArray(vertices: Float32Array, mode: number, pointSize: number): void {
    if (vertices.length === 0) return;
    const { gl } = this;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.DYNAMIC_DRAW);
    const stride = 6 * Float32Array.BYTES_PER_ELEMENT;
    gl.enableVertexAttribArray(this.positionLocation);
    gl.vertexAttribPointer(this.positionLocation, 2, gl.FLOAT, false, stride, 0);
    gl.enableVertexAttribArray(this.colorLocation);
    gl.vertexAttribPointer(this.colorLocation, 4, gl.FLOAT, false, stride, 2 * Float32Array.BYTES_PER_ELEMENT);
    gl.lineWidth(Math.max(1, pointSize - 3));
    gl.drawArrays(mode, 0, vertices.length / 6);
  }
}
