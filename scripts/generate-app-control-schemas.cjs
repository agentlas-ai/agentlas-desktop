"use strict";
// Build JSON argument documentation from the same TypeScript API that the app uses, including imported interfaces.
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), ts = require("typescript");

// Output order never follows checker internals. The checker keeps a union's members in type-id order and lists a mapped
// type's fields (Omit, Pick, Record) in the type-id order of its literal keys; type ids follow whatever the checker
// happened to resolve first, so an unrelated declaration (a dependency adding "hwpx" somewhere) reshuffled enums
// across the whole file. Literal members and union variants are sorted by value, fields keep their source order.
// No text sort uses the default collation, which follows LANG.
const byText = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const literalRank = value => (value === null ? 0 : typeof value === "boolean" ? 1 : typeof value === "number" ? 2 : 3);
const byLiteral = (a, b) => literalRank(a) - literalRank(b)
  || (typeof a === "string" ? byText(a, b) : Number(a) - Number(b));
const byJson = (a, b) => byText(JSON.stringify(a), JSON.stringify(b));

const slash = file => file.replace(/\\/g, "/");

function generateAppControlSchemas({ root, operations, check, outputDirectory = path.join(root, "electron/app-control") }) {
  const output = path.join(outputDirectory, "argument-schemas.generated.ts");
  // The program never depends on the caller's directory: automatic @types come from this checkout only.
  const options = {
    target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, moduleResolution: ts.ModuleResolutionKind.Node10,
    skipLibCheck: true, esModuleInterop: true, strict: true, typeRoots: [path.join(root, "node_modules/@types")],
  };
  const host = ts.createCompilerHost(options);
  host.getCurrentDirectory = () => root;
  const program = ts.createProgram([path.join(root, "shared/types.ts"), path.join(root, "shared/app-ui-preferences.ts"), path.join(root, "electron/preload.ts"), path.join(root, "electron/main.ts")], options, host);
  const checker = program.getTypeChecker();
  const inputsStamp = `// Read with typescript ${ts.version}.`;
  const shared = program.getSourceFile(path.join(root, "shared/types.ts"));
  const ipc = shared.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === "AgentlasIpc");
  const ipcType = checker.getTypeAtLocation(ipc);
  const flags = ts.TypeFlags;
  // typeToString prints a union in type-id order and elides members by that order once it passes 160 characters.
  // Print the full type with every union's members sorted by their text, then cut.
  const printer = ts.createPrinter({ removeComments: true });
  const printFile = ts.createSourceFile("describe.ts", "", ts.ScriptTarget.Latest);
  const printed = node => printer.printNode(ts.EmitHint.Unspecified, node, printFile);
  const sortUnions = context => function visit(node) {
    const next = ts.visitEachChild(node, visit, context);
    if (!ts.isUnionTypeNode(next)) return next;
    const members = next.types.map(member => [printed(member), member]).sort((a, b) => byText(a[0], b[0])).map(([, member]) => member);
    return ts.factory.updateUnionTypeNode(next, ts.factory.createNodeArray(members));
  };
  function sourceOrderedDescription(type, node) {
    if (!type || !node) return node;
    if (ts.isTypeReferenceNode(node) && node.typeArguments?.length) {
      const arguments_ = type.aliasTypeArguments ?? (type.objectFlags & ts.ObjectFlags.Reference ? checker.getTypeArguments(type) : []);
      if (arguments_.length === node.typeArguments.length) {
        return ts.factory.updateTypeReferenceNode(node, node.typeName,
          node.typeArguments.map((argument, index) => sourceOrderedDescription(arguments_[index], argument)));
      }
    }
    if (ts.isArrayTypeNode(node) && checker.isArrayType(type)) {
      return ts.factory.updateArrayTypeNode(node, sourceOrderedDescription(checker.getTypeArguments(type)[0], node.elementType));
    }
    if (ts.isUnionTypeNode(node) && type.isUnion()) {
      const parts = new Map(type.types.map(part => {
        const value = checker.typeToTypeNode(part, undefined, ts.NodeBuilderFlags.AllowUniqueESSymbolType | ts.NodeBuilderFlags.UseAliasDefinedOutsideCurrentScope
          | ts.NodeBuilderFlags.IgnoreErrors | ts.NodeBuilderFlags.NoTruncation);
        return [value && printed(value), part];
      }));
      return ts.factory.updateUnionTypeNode(node, node.types.map(part => sourceOrderedDescription(parts.get(printed(part)), part)));
    }
    if (!ts.isTypeLiteralNode(node) || !node.members.every(ts.isPropertySignature)) return node;
    const fields = checker.getPropertiesOfType(type), byName = new Map(fields.map(field => [fieldName(field), field]));
    const nameOf = member => ts.isIdentifier(member.name) || ts.isStringLiteral(member.name) || ts.isNumericLiteral(member.name) ? member.name.text : null;
    if (node.members.some(member => !byName.has(nameOf(member)))) return node;
    let members = node.members.map(member => {
      const field = byName.get(nameOf(member)), declaration = field.valueDeclaration ?? field.declarations?.[0] ?? ipc;
      return ts.factory.updatePropertySignature(member, member.modifiers, member.name, member.questionToken,
        sourceOrderedDescription(checker.getTypeOfSymbolAtLocation(field, declaration), member.type));
    });
    const mappedFromObject = fields.length === members.length && fields.every(field => {
      const declaration = field.valueDeclaration ?? field.declarations?.[0];
      return declaration && (ts.isPropertyAssignment(declaration) || ts.isShorthandPropertyAssignment(declaration));
    });
    if (mappedFromObject) {
      const order = new Map(sourceOrdered(fields).map((field, index) => [fieldName(field), index]));
      members = members.sort((a, b) => order.get(nameOf(a)) - order.get(nameOf(b)));
    }
    return ts.factory.updateTypeLiteralNode(node, ts.factory.createNodeArray(members));
  }
  const describe = type => {
    const node = checker.typeToTypeNode(type, undefined, ts.NodeBuilderFlags.AllowUniqueESSymbolType | ts.NodeBuilderFlags.UseAliasDefinedOutsideCurrentScope
      | ts.NodeBuilderFlags.IgnoreErrors | ts.NodeBuilderFlags.NoTruncation);
    const text = node ? printed(ts.transform(sourceOrderedDescription(type, node), [sortUnions]).transformed[0]) : checker.typeToString(type);
    return text.replace(/import\("[^\"]*"\)\./g, "").slice(0, 160);
  };
  // A symbol-keyed member's checker name embeds the symbol's id (__@iterator@97); its source name is stable.
  const fieldName = field => String(field.escapedName).startsWith("__@") ? checker.symbolToString(field) : field.name;
  // Fields in source order: grouped by the declaration that declares them (an interface before its base, an intersection's
  // parts in order), each group in declaration order. Fields with no declaration (a Record over literal keys) sort by name.
  function sourceOrdered(fields) {
    const groups = new Map();
    for (const field of fields) {
      const declaration = field.valueDeclaration ?? field.declarations?.[0];
      const owner = declaration?.parent ?? null;
      if (!groups.has(owner)) groups.set(owner, []);
      groups.get(owner).push({ field, at: declaration ? declaration.pos : -1, name: fieldName(field) });
    }
    return [...groups.values()].flatMap(group => group.sort((a, b) => a.at - b.at || byText(a.name, b.name)).map(entry => entry.field));
  }
  // Owner-local labels (the experience map's local titles) never reach an agent-facing schema; see relation-index.ts.
  const OWNER_LOCAL_FIELDS = new Set(["localLabel"]);
  function withoutOwnerLocalFields(node) {
    if (Array.isArray(node)) return node.map(withoutOwnerLocalFields);
    if (!node || typeof node !== "object") return node;
    const copy = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) {
        copy[key] = Object.fromEntries(Object.entries(value).filter(([name]) => !OWNER_LOCAL_FIELDS.has(name)).map(([name, field]) => [name, withoutOwnerLocalFields(field)]));
      } else if (key === "required" && Array.isArray(value)) copy[key] = value.filter((name) => !OWNER_LOCAL_FIELDS.has(name));
      else copy[key] = withoutOwnerLocalFields(value);
    }
    return copy;
  }
  function schema(type, depth = 0, seen = new Set()) {
    if (!type) return {};
    if (type.flags & (flags.Any | flags.Unknown)) return { description: "Host validates this JSON value." };
    if (type.isUnion()) {
      const parts = type.types.filter(t => !(t.flags & (flags.Undefined | flags.Never)));
      if (!parts.length) return {};
      const literals = parts.map(t => t.flags & flags.StringLiteral ? t.value : t.flags & flags.NumberLiteral ? t.value : t.flags & flags.BooleanLiteral ? t.intrinsicName === "true" : t.flags & flags.Null ? null : undefined);
      if (literals.every(v => v !== undefined)) return { enum: [...new Set(literals)].sort(byLiteral) };
      const variants = [...new Map(parts.map(t => { const value = schema(t, depth, seen); return [JSON.stringify(value), value]; })).values()].sort(byJson);
      return variants.length === 1 ? variants[0] : { anyOf: variants };
    }
    if (type.flags & flags.StringLiteral) return { enum: [type.value] };
    if (type.flags & flags.NumberLiteral) return { enum: [type.value] };
    if (type.flags & flags.BooleanLiteral) return { enum: [type.intrinsicName === "true"] };
    if (type.flags & flags.StringLike) return { type: "string" };
    if (type.flags & flags.NumberLike) return { type: "number" };
    if (type.flags & flags.BooleanLike) return { type: "boolean" };
    if (type.flags & flags.Null) return { type: "null" };
    const binaryName = type.getSymbol()?.getName();
    if (["Uint8Array", "Buffer", "ArrayBuffer"].includes(binaryName)) return {
      oneOf: [
        { type: "array", items: { type: "integer", minimum: 0, maximum: 255 } },
        { type: "object", properties: { base64: { type: "string" } }, required: ["base64"], additionalProperties: false },
      ],
      "x-agentlas-binary": binaryName === "ArrayBuffer" ? "ArrayBuffer" : "Uint8Array",
    };
    // These finite, source-backed records also occur inside FinanceAIResult search/data result entries.
    // Give their fields the same schema as a direct search response instead of truncating identity to prose.
    // The seen guard still terminates cycles; unrelated operation depth limits remain unchanged.
    if (["FinanceSearchResult", "FinanceSecurityIdentity", "FinanceConversationDataResult", "FinanceDataResult"].includes(binaryName)) depth = 0;
    if (depth >= 4 || seen.has(type)) return { description: describe(type) };
    const nextSeen = new Set(seen); nextSeen.add(type);
    if (checker.isTupleType(type)) {
      const items = checker.getTypeArguments(type), target = type.target;
      const rest = target.elementFlags.findIndex(flag => flag & (ts.ElementFlags.Rest | ts.ElementFlags.Variadic));
      return { type: "array", items: items.slice(0, rest < 0 ? items.length : rest).map(item => schema(item, depth + 1, nextSeen)),
        minItems: target.minLength, ...(rest < 0 ? { maxItems: target.fixedLength, additionalItems: false }
          : { additionalItems: schema(items[rest], depth + 1, nextSeen) }) };
    }
    if (checker.isArrayType(type)) {
      const items = checker.getTypeArguments(type);
      return { type: "array", items: items.length === 1 ? schema(items[0], depth + 1, nextSeen) : {} };
    }
    if (checker.getSignaturesOfType(type, ts.SignatureKind.Call).length) return { description: "A callback cannot be supplied as JSON." };
    const fields = sourceOrdered(checker.getPropertiesOfType(type));
    const properties = {}, required = [];
    for (const field of fields.slice(0, 80)) {
      const declaration = field.valueDeclaration ?? field.declarations?.[0] ?? ipc;
      properties[fieldName(field)] = schema(checker.getTypeOfSymbolAtLocation(field, declaration), depth + 1, nextSeen);
      if (!(field.flags & ts.SymbolFlags.Optional)) required.push(fieldName(field));
    }
    const index = checker.getIndexTypeOfType(type, ts.IndexKind.String);
    return { type: "object", properties, ...(required.length ? { required } : {}),
      additionalProperties: index ? schema(index, depth + 1, nextSeen) : fields.length > 80,
      ...(fields.length > 80 ? { description: `${describe(type)}; additional fields are checked by the host.` } : {}) };
  }
  function operationType(operation) {
    let type = ipcType;
    const segments = operation.path.split(".");
    for (const segment of segments) {
      const field = checker.getPropertyOfType(checker.getNonNullableType(type), segment);
      if (!field) return null;
      type = checker.getTypeOfSymbolAtLocation(field, field.valueDeclaration ?? field.declarations?.[0] ?? ipc);
    }
    return checker.getNonNullableType(type);
  }
  const unwrap = node => {
    while (node && (ts.isAsExpression(node) || ts.isParenthesizedExpression(node) || ts.isNonNullExpression(node))) node = node.expression;
    return node;
  };
  function constant(node, bindings) {
    node = unwrap(node);
    if (!node) return undefined;
    if (ts.isStringLiteralLike(node)) return node.text;
    if (ts.isIdentifier(node)) return bindings.get(node.text);
    if (ts.isArrayLiteralExpression(node)) return node.elements.map(element => constant(element, bindings));
    if (ts.isTemplateExpression(node)) {
      let value = node.head.text;
      for (const span of node.templateSpans) {
        const part = constant(span.expression, bindings);
        if (typeof part !== "string") return undefined;
        value += part + span.literal.text;
      }
      return value;
    }
    return undefined;
  }
  function bind(name, value, bindings) {
    if (ts.isIdentifier(name)) bindings.set(name.text, value);
    else if (ts.isArrayBindingPattern(name) && Array.isArray(value)) {
      name.elements.forEach((element, index) => { if (ts.isBindingElement(element)) bind(element.name, value[index], bindings); });
    }
  }
  const docs = {};
  for (const operation of operations) {
    const type = operationType(operation);
    const signatures = type ? checker.getSignaturesOfType(type, ts.SignatureKind.Call) : [];
    const properties = {}, required = [];
    operation.params.forEach((name, index) => {
      const parameters = signatures.map(signature => signature.parameters.find(p => p.name === name) ?? signature.parameters[index]);
      const variants = parameters.filter(Boolean).map(parameter => {
        const declaration = parameter?.valueDeclaration ?? parameter?.declarations?.[0];
        const parameterType = parameter && checker.getTypeOfSymbolAtLocation(parameter, declaration ?? ipc);
        return schema(parameterType);
      });
      const unique = [...new Map(variants.map(value => [JSON.stringify(value), value])).values()];
      properties[name] = unique.length > 1 ? { anyOf: unique } : unique[0] ?? {};
      // An optional callable is still callable. An overload that permits omission makes this named argument optional.
      if (parameters.length && parameters.every(parameter => {
        const declaration = parameter?.valueDeclaration ?? parameter?.declarations?.[0];
        return !!declaration && !declaration.questionToken && !declaration.initializer;
      })) required.push(name);
    });
    docs[operation.path] = { type: "object", properties, ...(required.length ? { required } : {}), additionalProperties: false };
  }
  const preferenceSource = program.getSourceFile(path.join(root, "shared/app-ui-preferences.ts"));
  const preferenceInterface = preferenceSource.statements.find(node => ts.isInterfaceDeclaration(node) && node.name.text === "AppUiPreferences");
  if (!preferenceInterface) throw new Error("AppUiPreferences interface was not found");
  const preferenceType = checker.getTypeAtLocation(preferenceInterface);
  const preferenceSchemas = {};
  for (const field of sourceOrdered(checker.getPropertiesOfType(preferenceType))) {
    const declaration = field.valueDeclaration ?? field.declarations?.[0] ?? preferenceInterface;
    preferenceSchemas[field.name] = schema(checker.getTypeOfSymbolAtLocation(field, declaration));
  }
  // ── operation contracts (native-harness NH19, doc 14 §6) ────────────────────────────────────────────────────────
  // What each operation returns, which Main entry runs it, and the push channels the bridges subscribe to, all read
  // from the TypeScript the app runs: the bridge's declared return type, else
  // the registered Main handler's return type; and the registration
  // call itself. Nothing is inferred from words in a name; a result no source types stays "untyped" with the reason.
  const untypedType = type => !type || !!(type.flags & (flags.Any | flags.Unknown));
  const awaitedOf = type => type ? checker.getAwaitedType(type) ?? type : type;
  const resultSchema = type => {
    const value = awaitedOf(type);
    if (value.flags & (flags.Void | flags.Undefined)) return { type: "null", description: "Returns nothing (JSON null)." };
    return schema(value, 1);
  };
  const registrations = new Map(), prefixRegistrations = new Map();
  const electronDirectory = path.join(root, "electron") + path.sep;
  function scanRegistrations(source) {
    if (!/registerAppControlDomainIpc\(|\.handle\(|\bhandle\(|\bregister\(/.test(source.text)) return;
    const visit = (node, bindings) => {
      if (ts.isVariableDeclaration(node) && node.initializer) bind(node.name, constant(node.initializer, bindings), bindings);
      if (ts.isForOfStatement(node)) {
        const values = constant(node.expression, bindings);
        const declaration = ts.isVariableDeclarationList(node.initializer) && node.initializer.declarations[0];
        if (Array.isArray(values) && declaration) {
          for (const value of values) { const iteration = new Map(bindings); bind(declaration.name, value, iteration); visit(node.statement, iteration); }
          return;
        }
      }
      if (ts.isCallExpression(node)) {
        const callee = node.expression.getText(source);
        const domain = callee === "registerAppControlDomainIpc";
        if (domain || callee === "register" || callee === "handle" || /\.handle$/.test(callee)) {
          const offset = domain ? 1 : 0;
          const argument = unwrap(node.arguments[offset]);
          // A literal, a folded loop constant, or a const-asserted table member (CH.status) the checker types exactly.
          let channel = constant(argument, bindings);
          if (typeof channel !== "string" && argument) { const literal = checker.getTypeAtLocation(argument); if (literal.isStringLiteral()) channel = literal.value; }
          const entry = { file: path.relative(root, source.fileName), domain, handler: node.arguments[offset + 1], shared: false };
          if (typeof channel === "string" && channel.includes(":")) {
            const prior = registrations.get(channel);
            if (!prior || domain && !prior.domain) registrations.set(channel, entry);
          } else if (argument && ts.isTemplateExpression(argument) && argument.head.text.endsWith(":")) {
            // `prefix:${method}` over a runtime table: every channel under that prefix is registered by this call.
            const prior = prefixRegistrations.get(argument.head.text);
            if (!prior || domain && !prior.domain) prefixRegistrations.set(argument.head.text, { ...entry, shared: true });
          }
        }
      }
      ts.forEachChild(node, child => visit(child, bindings));
    };
    visit(source, new Map());
  }
  for (const source of [...program.getSourceFiles()].sort((a, b) => a.fileName.localeCompare(b.fileName, "en"))) {
    if (source.fileName.startsWith(electronDirectory) && !source.isDeclarationFile) scanRegistrations(source);
  }
  function handlerReturn(registration) {
    const handler = registration && unwrap(registration.handler);
    if (!handler) return null;
    if (ts.isArrowFunction(handler) || ts.isFunctionExpression(handler)) {
      const signature = checker.getSignatureFromDeclaration(handler);
      return signature ? checker.getReturnTypeOfSignature(signature) : null;
    }
    if (ts.isIdentifier(handler) || ts.isPropertyAccessExpression(handler)) {
      const signature = checker.getSignaturesOfType(checker.getTypeAtLocation(handler), ts.SignatureKind.Call)[0];
      return signature ? checker.getReturnTypeOfSignature(signature) : null;
    }
    return null;
  }
  const contracts = {};
  for (const operation of operations) {
    const registration = registrations.get(operation.channel)
      ?? [...prefixRegistrations].find(([prefix]) => operation.channel.startsWith(prefix) && !operation.channel.slice(prefix.length).includes(":"))?.[1];
    const type = operationType(operation);
    const signature = type && checker.getSignaturesOfType(type, ts.SignatureKind.Call)[0];
    const bridge = signature ? checker.getReturnTypeOfSignature(signature) : null;
    let output, basis, untypedReason, handlerAgreement;
    // The registered Main handler's return type is what the call actually sends back, so it leads. A `prefix:${method}`
    // table registration shares one handler across methods, so its type says nothing about one operation.
    const handled = registration && !registration.shared ? handlerReturn(registration) : null;
    const isVoid = value => !!(awaitedOf(value).flags & (flags.Void | flags.Undefined));
    if (!untypedType(awaitedOf(handled))) {
      output = resultSchema(handled); basis = isVoid(handled) ? "void" : "main-handler-type";
      // Where the renderer's bridge also declares a type, record whether the handler's result is assignable to it.
      handlerAgreement = untypedType(awaitedOf(bridge)) ? "bridge-untyped" : checker.isTypeAssignableTo(awaitedOf(handled), awaitedOf(bridge)) ? "assignable" : "mismatch";
    } else if (!untypedType(awaitedOf(bridge))) {
      output = resultSchema(bridge); basis = isVoid(bridge) ? "void" : "bridge-type";
      handlerAgreement = registration?.shared ? "shared-table-handler" : "handler-untyped";
    } else {
      untypedReason = !registration ? "handler-not-found-statically" : "handler-returns-untyped";
      output = { description: "The handler returns an untyped JSON value; read it as data." }; basis = "untyped";
    }
    // app.call strips owner-local map titles before an agent sees the result (relation-index.ts withoutOwnerLocalLabels),
    // so the agent-facing contract does not list them either.
    output = withoutOwnerLocalFields(output);
    contracts[operation.path] = { output, outputBasis: basis, ...(untypedReason ? { untypedReason } : {}), ...(handlerAgreement ? { handlerAgreement } : {}),
      execution: registration?.domain ? "domain-service" : "owner-interaction",
      registration: registration ? registration.file : "not-found-statically" };
  }
  // Push channels: a member of an exposed bridge whose body subscribes with ipcRenderer.on("<channel>"), or a generic
  // `on(channel, handler)` member that admits channels by prefix (channel.startsWith("invoke:event:")) — each prefix is a
  // per-id stream. The payload is the first parameter of the callback the member takes, typed by the preload itself.
  // app.call is request/response, so no push channel is callable through it.
  const events = [];
  const bridgeObjects = [];
  for (const [file, surface] of [["electron/preload.ts", "desktop"]]) {
    const source = program.getSourceFile(path.join(root, file));
    const objectOf = node => {
      node = unwrap(node);
      if (node && ts.isCallExpression(node) && node.expression.getText(source) === "Object.freeze") node = unwrap(node.arguments[0]);
      if (node && ts.isIdentifier(node)) {
        const declaration = checker.getSymbolAtLocation(node)?.valueDeclaration;
        if (declaration && ts.isVariableDeclaration(declaration) && declaration.initializer) return objectOf(declaration.initializer);
      }
      return node && ts.isObjectLiteralExpression(node) ? node : null;
    };
    const find = node => {
      if (ts.isCallExpression(node) && /exposeInMainWorld$/.test(node.expression.getText(source)) && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) {
        const name = node.arguments[0].text;
        // `agentlas` exposes `api` (or its One-window subset); the members are api's.
        let object = name === "agentlas" ? null : objectOf(node.arguments[1]);
        if (name === "agentlas") {
          const visitApi = child => { if (!object && ts.isVariableDeclaration(child) && ts.isIdentifier(child.name) && child.name.text === "api" && child.initializer) object = objectOf(child.initializer); ts.forEachChild(child, visitApi); };
          visitApi(source);
        }
        if (object && !bridgeObjects.some(entry => entry.object === object)) bridgeObjects.push({ name, object, source, surface });
      }
      ts.forEachChild(node, find);
    };
    find(source);
  }
  const payloadOf = fn => {
    const signature = checker.getSignaturesOfType(checker.getTypeAtLocation(fn), ts.SignatureKind.Call)[0];
    const callback = signature?.parameters.find(parameter => {
      const declaration = parameter.valueDeclaration ?? parameter.declarations?.[0];
      return declaration && checker.getSignaturesOfType(checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(parameter, declaration)), ts.SignatureKind.Call).length;
    });
    const callbackDeclaration = callback && (callback.valueDeclaration ?? callback.declarations?.[0]);
    const callbackSignature = callbackDeclaration && checker.getSignaturesOfType(checker.getNonNullableType(checker.getTypeOfSymbolAtLocation(callback, callbackDeclaration)), ts.SignatureKind.Call)[0];
    const payload = callbackSignature?.parameters[0];
    const payloadDeclaration = payload && (payload.valueDeclaration ?? payload.declarations?.[0]);
    const payloadType = payloadDeclaration && checker.getTypeOfSymbolAtLocation(payload, payloadDeclaration);
    if (!callbackSignature) return { payloadSchema: { description: "The member's callback is untyped." }, payloadBasis: "untyped" };
    if (!payload) return { payloadSchema: { type: "null", description: "The callback takes no payload." }, payloadBasis: "none" };
    if (untypedType(payloadType)) return { payloadSchema: { description: "The callback payload is untyped; read it as data." }, payloadBasis: "untyped" };
    return { payloadSchema: schema(payloadType, 1), payloadBasis: "bridge-type" };
  };
  for (const { name, object, source, surface } of bridgeObjects) {
    const root = name === "agentlas" ? "" : name;
    const walk = (literal, prefix) => {
      for (const property of literal.properties) {
        if (!ts.isPropertyAssignment(property) && !ts.isMethodDeclaration(property)) continue;
        const key = property.name && (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) ? property.name.text : null;
        if (!key) continue;
        const at = prefix ? `${prefix}.${key}` : key;
        let value = ts.isPropertyAssignment(property) ? unwrap(property.initializer) : property;
        if (ts.isCallExpression(value) && value.expression.getText(source) === "Object.freeze") value = unwrap(value.arguments[0]);
        if (ts.isObjectLiteralExpression(value)) { walk(value, at); continue; }
        if (!ts.isArrowFunction(value) && !ts.isFunctionExpression(value) && !ts.isMethodDeclaration(value) || !value.body) continue;
        const channels = new Set(), prefixes = new Set();
        let dynamic = false;
        const visit = node => {
          if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "on"
            && /ipcRenderer$/.test(node.expression.expression.getText(source)) && node.arguments[0]) {
            if (ts.isStringLiteralLike(node.arguments[0])) channels.add(node.arguments[0].text); else dynamic = true;
          }
          if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "startsWith"
            && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0]) && node.arguments[0].text.endsWith(":")) prefixes.add(node.arguments[0].text);
          ts.forEachChild(node, visit);
        };
        visit(value.body);
        const member = root ? `${root}.${at}` : at;
        if (channels.size === 1 && !dynamic) events.push({ member, surface, channel: [...channels][0], ...payloadOf(value) });
        else if (dynamic && !channels.size) for (const streamPrefix of [...prefixes].sort()) events.push({ member, surface, channel: `${streamPrefix}<id>`, ...payloadOf(value) });
      }
    };
    walk(object, "");
  }
  events.sort((a, b) => a.member.localeCompare(b.member, "en"));
  // Result types repeat (the same chat, project or manuscript record under many operations). A sub-schema of 200+
  // characters that occurs more than once is stored once under $defs and referenced; descriptors attach the $defs an
  // operation uses, so each output schema stays a complete JSON Schema.
  // Only schema positions are shared (a property's schema, items, anyOf/oneOf members, additional*): keyword containers
  // such as a `properties` map stay in place, so every reference still sits where a schema belongs.
  const schemaChildren = (node, visit) => {
    const copy = {};
    for (const [key, value] of Object.entries(node)) {
      if (key === "properties" && value && typeof value === "object" && !Array.isArray(value)) copy[key] = Object.fromEntries(Object.entries(value).map(([name, field]) => [name, visit(field)]));
      else if ((key === "anyOf" || key === "oneOf") && Array.isArray(value)) copy[key] = value.map(visit);
      else if (key === "items") copy[key] = Array.isArray(value) ? value.map(visit) : visit(value);
      else if ((key === "additionalProperties" || key === "additionalItems") && value && typeof value === "object") copy[key] = visit(value);
      else copy[key] = value;
    }
    return copy;
  };
  const occurrences = new Map();
  const count = node => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    const text = JSON.stringify(node);
    if (text.length >= 200) occurrences.set(text, (occurrences.get(text) ?? 0) + 1);
    schemaChildren(node, count);
    return node;
  };
  for (const key of Object.keys(contracts).sort()) count(contracts[key].output);
  for (const event of events) count(event.payloadSchema);
  const defs = {};
  const intern = (node, top = false) => {
    if (!node || typeof node !== "object" || Array.isArray(node)) return node;
    const text = JSON.stringify(node);
    const copy = schemaChildren(node, child => intern(child));
    if (!top && text.length >= 200 && (occurrences.get(text) ?? 0) > 1) {
      const id = `d${crypto.createHash("sha256").update(text).digest("hex").slice(0, 12)}`;
      defs[id] ??= copy;
      return { $ref: `#/$defs/${id}` };
    }
    return copy;
  };
  for (const key of Object.keys(contracts)) contracts[key].output = intern(contracts[key].output, true);
  for (const event of events) event.payloadSchema = intern(event.payloadSchema, true);
  const contractOutput = path.join(outputDirectory, "operation-contracts.generated.ts");
  const contractBody = "// Generated from the app's TypeScript bridges and Main handlers by scripts/generate-app-control-catalog.cjs. Do not edit.\n"
    + "export type AppControlOutputBasis = \"bridge-type\" | \"void\" | \"main-handler-type\" | \"daemon-command-type\" | \"untyped\";\n"
    + "export interface AppControlGeneratedContract { output: Record<string, unknown>; outputBasis: AppControlOutputBasis; untypedReason?: string; /** Main handler result vs the renderer bridge's declared type. */ handlerAgreement?: \"assignable\" | \"mismatch\" | \"bridge-untyped\" | \"handler-untyped\" | \"shared-table-handler\"; execution: \"domain-service\" | \"owner-interaction\"; registration: string; daemonCommand?: string }\n"
    + "export interface AppControlEventChannel { member: string; surface: \"desktop\"; /** Exact channel, or \"<prefix>:<id>\" for a per-id stream. */ channel: string; payloadSchema: Record<string, unknown>; payloadBasis: \"bridge-type\" | \"none\" | \"untyped\" }\n"
    + "export const APP_CONTROL_OPERATION_CONTRACTS: Readonly<Record<string, AppControlGeneratedContract>> = {\n"
    + Object.keys(contracts).sort().map(key => `${JSON.stringify(key)}:${JSON.stringify(contracts[key])}`).join(",\n") + "};\n"
    + "export const APP_CONTROL_EVENT_CHANNELS: readonly AppControlEventChannel[] = [\n"
    + events.map(event => JSON.stringify(event)).join(",\n") + "];\n"
    + "/** Shared result sub-schemas referenced as {\"$ref\":\"#/$defs/<id>\"}. */\n"
    + "export const APP_CONTROL_OUTPUT_DEFS: Readonly<Record<string, Record<string, unknown>>> = {\n"
    + Object.keys(defs).sort().map(key => `${JSON.stringify(key)}:${JSON.stringify(defs[key])}`).join(",\n") + "};\n";
  const body = "// Generated from the app's TypeScript bridges by scripts/generate-app-control-catalog.cjs.\n" + inputsStamp + "\n"
    + "export const APP_CONTROL_ARGUMENT_SCHEMAS: Readonly<Record<string, Record<string, unknown>>> = "
    + JSON.stringify(docs, null, 0).replace(/\},\"([^\"]+)\":\{\"type\":\"object\",\"properties\"/g, "},\n\"$1\":{\"type\":\"object\",\"properties\"") + ";\n"
    + "export const APP_UI_PREFERENCE_VALUE_SCHEMAS: Readonly<Record<string, Record<string, unknown>>> = "
    + JSON.stringify(preferenceSchemas, null, 0) + ";\n";
  if (check) {
    const current = fs.existsSync(output) ? fs.readFileSync(output, "utf8") : "";
    const recorded = current.split("\n")[1] ?? "";
    if (current && recorded !== inputsStamp && /^\/\/ Read with typescript /.test(recorded)) {
      throw new Error(`app-control argument schemas were read from other dependency builds than this tree's pinned ones.\n  file: ${recorded}\n  here: ${inputsStamp}\n`
        + "If package-lock.json or typescript moved, regenerate (node scripts/generate-app-control-catalog.cjs). Otherwise the committed files were read from\n"
        + "an unpinned build: regenerate them in a tree that holds the lock's build.");
    }
    if (current !== body) throw new Error("app-control argument schemas are stale: run node scripts/generate-app-control-catalog.cjs");
    if (!fs.existsSync(contractOutput) || fs.readFileSync(contractOutput, "utf8") !== contractBody) throw new Error("app-control operation contracts are stale: run node scripts/generate-app-control-catalog.cjs");
  } else {
    fs.mkdirSync(path.dirname(output), { recursive: true }); fs.writeFileSync(output, body); fs.writeFileSync(contractOutput, contractBody);
  }
  return { count: Object.keys(docs).length };
}

module.exports = { generateAppControlSchemas };
