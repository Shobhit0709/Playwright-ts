import ts from 'typescript-js'; // TypeScript 5 under an alias: the project's own `typescript` is 7.x, which has no JS compiler API

/**
 * Additive check for page objects (npm run pageobjects:check). Page objects are shared by many tests, so the
 * generator may only ADD to an existing class. Compared with its version at HEAD, an existing class must keep:
 *  - the class itself (same name, same modifiers such as export, same extends/implements);
 *  - every member (property, method, getter, setter, static member) under the same name and static-ness,
 *    with the same printed declaration: modifiers, type, parameters, return type, initializer and body.
 * Comments and formatting are ignored. New members, new classes and new files are fine.
 * One relaxation: the constructor keeps its parameter list and every existing statement in the same order, but new
 * statements may be inserted (a new locator needs an assignment there).
 * Only class members are compared; other top-level code in the file is not checked.
 */
export interface PageObjectProblem {
  file: string;
  /** Class name, or "Class.member". */
  member: string;
  message: string;
}

const printer = ts.createPrinter({ removeComments: true, newLine: ts.NewLineKind.LineFeed });

function parse(source: string, file: string): ts.SourceFile {
  return ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
}
/** Printed form without comments, with whitespace collapsed and trailing commas dropped, so formatting alone never counts as a change. */
const print = (node: ts.Node, sf: ts.SourceFile) =>
  printer
    .printNode(ts.EmitHint.Unspecified, node, sf)
    .replace(/\s+/g, ' ')
    .replace(/,?\s*([}\])])/g, '$1') // also normalises the space before a closing bracket
    .trim();
const isStatic = (m: ts.ClassElement) => ts.canHaveModifiers(m) && !!ts.getModifiers(m)?.some((x) => x.kind === ts.SyntaxKind.StaticKeyword);

function classes(sf: ts.SourceFile): Map<string, ts.ClassDeclaration> {
  const out = new Map<string, ts.ClassDeclaration>();
  const visit = (n: ts.Node) => {
    if (ts.isClassDeclaration(n) && n.name && !out.has(n.name.text)) out.set(n.name.text, n);
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}

/** Header of a class: modifiers, name, type parameters, heritage (everything before the member list). */
function classHeader(c: ts.ClassDeclaration, sf: ts.SourceFile): string {
  const text = print(c, sf);
  const brace = text.indexOf('{');
  return brace === -1 ? text : text.slice(0, brace).trim();
}

interface Member {
  key: string;
  label: string;
  printed: string[];
  node: ts.ClassElement;
}

function members(c: ts.ClassDeclaration, sf: ts.SourceFile): Map<string, Member> {
  const out = new Map<string, Member>();
  let blocks = 0;
  for (const m of c.members) {
    let kind: string;
    let name: string;
    if (ts.isConstructorDeclaration(m)) {
      kind = 'constructor';
      name = 'constructor';
    } else if (ts.isMethodDeclaration(m)) {
      kind = 'method';
      name = m.name.getText(sf);
    } else if (ts.isPropertyDeclaration(m)) {
      kind = 'property';
      name = m.name.getText(sf);
    } else if (ts.isGetAccessorDeclaration(m)) {
      kind = 'get';
      name = m.name.getText(sf);
    } else if (ts.isSetAccessorDeclaration(m)) {
      kind = 'set';
      name = m.name.getText(sf);
    } else if (ts.isClassStaticBlockDeclaration(m)) {
      kind = 'static-block';
      name = String(blocks++);
    } else {
      kind = 'other';
      name = print(m, sf);
    }
    const stat = kind !== 'constructor' && kind !== 'static-block' && isStatic(m);
    const key = kind === 'constructor' ? 'constructor' : `${stat ? 'static ' : ''}${kind} ${name}`;
    const label = kind === 'constructor' ? 'constructor' : `${stat ? 'static ' : ''}${kind === 'get' || kind === 'set' ? kind + ' ' : ''}${name}`;
    const existing = out.get(key);
    if (existing) existing.printed.push(print(m, sf));
    else out.set(key, { key, label, printed: [print(m, sf)], node: m });
  }
  return out;
}

/** True when `small` is a subsequence of `big` (same order, extra items allowed in between). */
function isSubsequence(small: string[], big: string[]): boolean {
  let i = 0;
  for (const item of big) if (i < small.length && item === small[i]) i++;
  return i === small.length;
}

function constructorParts(m: Member, sf: ts.SourceFile) {
  const impl = (m.node as ts.ConstructorDeclaration);
  const params = impl.parameters.map((p) => print(p, sf)).join(', ');
  const mods = (ts.getModifiers(impl) ?? []).map((x) => x.getText(sf)).join(' ');
  const statements = (impl.body?.statements ?? []).map((s) => print(s, sf));
  return { params, mods, statements };
}

/** Compares one file's classes before and after. `before` is the version at HEAD. */
export function compareClassMembers(before: string, after: string, file = 'file.ts'): PageObjectProblem[] {
  const problems: PageObjectProblem[] = [];
  const sfBefore = parse(before, file);
  const sfAfter = parse(after, file);
  const classesBefore = classes(sfBefore);
  const classesAfter = classes(sfAfter);

  for (const [className, cb] of classesBefore) {
    const ca = classesAfter.get(className);
    if (!ca) {
      problems.push({ file, member: className, message: 'class removed or renamed' });
      continue;
    }
    if (classHeader(cb, sfBefore) !== classHeader(ca, sfAfter)) {
      problems.push({ file, member: className, message: `class declaration changed (was "${classHeader(cb, sfBefore)}", now "${classHeader(ca, sfAfter)}")` });
    }
    const mb = members(cb, sfBefore);
    const ma = members(ca, sfAfter);
    for (const [k, m] of mb) {
      const other = ma.get(k);
      const where = `${className}.${m.label}`;
      if (!other) {
        problems.push({ file, member: where, message: 'removed or renamed' });
      } else if (m.key === 'constructor') {
        const b = constructorParts(m, sfBefore);
        const a = constructorParts(other, sfAfter);
        if (b.mods !== a.mods || b.params !== a.params) problems.push({ file, member: where, message: 'constructor modifiers or parameters changed' });
        else if (!isSubsequence(b.statements, a.statements)) problems.push({ file, member: where, message: 'an existing constructor statement was removed, changed or reordered (new statements may be added)' });
      } else if (m.printed.length !== other.printed.length || m.printed.some((p, i) => p !== other.printed[i])) {
        problems.push({ file, member: where, message: 'body, type or signature changed' });
      }
    }
  }
  return problems;
}

/**
 * Compares many files. `after` is the working tree (path -> source), `head` the committed versions of the same paths.
 * A file that exists only in `after` is new (fine). A file only in `head` was removed (a problem).
 */
export function checkPageObjects(after: Map<string, string>, head: Map<string, string>): PageObjectProblem[] {
  const problems: PageObjectProblem[] = [];
  for (const [file, before] of head) {
    const now = after.get(file);
    if (now === undefined) problems.push({ file, member: '(file)', message: 'file removed or renamed' });
    else problems.push(...compareClassMembers(before, now, file));
  }
  return problems;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Heal mode (npm run pageobjects:check -- --mode heal, and npm run heal:check).
 * A heal may change the BODY of a page-object member (a locator, a condition-based wait) and may add members.
 * It may not remove, rename or change the signature of a member that another test uses:
 *  - method, getter, setter: modifiers, name, type parameters, parameters and return type;
 *  - property: modifiers, name, optionality and type annotation (the initializer, usually a locator, may change);
 *  - constructor: modifiers and parameters (protected when another test creates the class).
 * The class itself may not be removed, renamed or get another header. `isUsed(className, memberName)` says whether
 * another test uses a member; the constructor is asked as memberName "constructor".
 * ------------------------------------------------------------------------------------------------------------- */
export type MemberUse = (className: string, memberName: string) => boolean;

function memberName(label: string): string {
  return label.replace(/^(static )?(get |set )?/, '');
}

function signatureOf(m: ts.ClassElement, sf: ts.SourceFile): string {
  const mods = (ts.canHaveModifiers(m) ? (ts.getModifiers(m) ?? []) : []).map((x) => x.getText(sf)).join(' ');
  const q = (n: ts.Node | undefined) => (n ? print(n, sf) : '');
  if (ts.isMethodDeclaration(m) || ts.isGetAccessorDeclaration(m) || ts.isSetAccessorDeclaration(m)) {
    const tp = ('typeParameters' in m && m.typeParameters ? m.typeParameters.map((p) => print(p, sf)).join(',') : '');
    return `${mods} ${m.name.getText(sf)}${ts.isMethodDeclaration(m) && m.questionToken ? '?' : ''}<${tp}>(${m.parameters.map((p) => print(p, sf)).join(', ')}): ${q(m.type)}`;
  }
  if (ts.isPropertyDeclaration(m)) {
    return `${mods} ${m.name.getText(sf)}${m.questionToken ? '?' : ''}${m.exclamationToken ? '!' : ''}: ${q(m.type)}`;
  }
  if (ts.isConstructorDeclaration(m)) return `${mods} constructor(${m.parameters.map((p) => print(p, sf)).join(', ')})`;
  return print(m, sf);
}

/** Compares one page-object file before and after a heal. See the block comment above for what is allowed. */
export function compareClassMembersHeal(before: string, after: string, file: string, isUsed: MemberUse): PageObjectProblem[] {
  const problems: PageObjectProblem[] = [];
  const sfBefore = parse(before, file);
  const sfAfter = parse(after, file);
  const classesAfter = classes(sfAfter);
  for (const [className, cb] of classes(sfBefore)) {
    const ca = classesAfter.get(className);
    if (!ca) {
      problems.push({ file, member: className, message: 'class removed or renamed' });
      continue;
    }
    if (classHeader(cb, sfBefore) !== classHeader(ca, sfAfter)) {
      problems.push({ file, member: className, message: `class declaration changed (was "${classHeader(cb, sfBefore)}", now "${classHeader(ca, sfAfter)}")` });
    }
    const mb = members(cb, sfBefore);
    const ma = members(ca, sfAfter);
    for (const [k, m] of mb) {
      const name = k === 'constructor' ? 'constructor' : memberName(m.label);
      if (!isUsed(className, name)) continue;
      const where = `${className}.${m.label}`;
      const other = ma.get(k);
      if (!other) problems.push({ file, member: where, message: 'removed or renamed, but another test uses it' });
      else if (signatureOf(m.node, sfBefore) !== signatureOf(other.node, sfAfter)) problems.push({ file, member: where, message: 'name, modifiers, parameters or type changed, but another test uses it' });
    }
  }
  return problems;
}
