# Highlighted languages

One sample block per language in the highlight.js registry
(`src/lib/highlight/registry.ts`) — the human-review corpus for syntax
highlighting. Blocks mirror the grammar contract fixtures
(`src/lib/highlight/__tests__/fixtures.ts`) exactly; the corpus test fails on
any drift. `plaintext` is the only block that stays plain on purpose.

Auto-detected fences (no language tag) are covered separately in
`Rendering-All.md`.

## Original nine

### `javascript`

```javascript
const greet = (name) => `hi ${name}`; // say hi
/** @param {string} s */
console.log(greet("x"), 1.5);
```

### `typescript`

```typescript
type Id = number;
function f(x: Id): string { return `${x}`; }
class A extends B { private y = 1; }
```

### `python`

```python
def greet(name: str) -> str:
    # say hi
    return f"hi {name}"
```

### `css`

```css
.btn:hover { color: #fff; margin: 1px; }
@media (min-width: 10px) { .a { --v: 2; } }
```

### `xml`

```xml
<?xml version="1.0"?><a href="x" b='2'>t</a><!-- note -->
```

### `json`

```json
{"a": 1, "b": [true, null], "c": "s"}
```

### `bash`

```bash
#!/bin/bash
# note
for f in *.txt; do
  echo "$f" | grep -q x && exit 1
done
```

### `markdown`

```markdown
# Head

- item **bold** *em* `code`
> quote
[link](url)

```

### `sql`

```sql
SELECT a, COUNT(*) FROM t WHERE x = 's' -- note
GROUP BY a;
```

## Popular batch

### `yaml`

```yaml
title: Demo
count: 3
list:
  - one # note
  - "two"
```

### `java`

```java
// note
public class A extends B {
  private final String name = "x";
  public int f(int x) { return x + 1; }
}
```

### `c`

```c
/* note */
#include <stdio.h>
int main(void) { printf("%d", 42); return 0; }
```

### `cpp`

```cpp
// note
#include <vector>
template <class T> T f(T x) { return x; }
class A : public B {};
```

### `csharp`

```csharp
// note
namespace N { public class A : B { private string s = "x"; public int F(int x) => x + 1; } }
```

### `go`

```go
package main

// note
func main() {
	s := "hi"
	fmt.Println(s, 42)
}
```

### `rust`

```rust
// note
fn greet(name: &str) -> String {
    format!("hi {}", name)
}
struct A { x: i32 }
```

### `php`

```php
<?php
// note
function greet($name) {
  return "hi " . $name;
}
?>
```

### `ruby`

```ruby
# note
class A < B
  def greet(name)
    "hi #{name}"
  end
end
```

### `swift`

```swift
// note
import Foundation
struct A {
  let name: String
  func f(x: Int) -> Int { return x + 1 }
}
```

### `kotlin`

```kotlin
// note
fun greet(name: String): String = "hi $name"
class A : B() { val x = 1 }
```

### `dart`

```dart
// note
import 'dart:async';
class A extends B {
  final String name;
  int f(int x) => x + 1;
}
```

### `powershell`

```powershell
# note
function Get-Greeting([string]$Name) {
  Write-Output "hi $Name"
}
$items = @(1, 2, 3)
```

### `r`

```r
# note
f <- function(x) {
  mean(x, na.rm = TRUE)
}
result <- f(c(1, 2))
```

### `lua`

```lua
-- note
local function greet(name)
  return "hi " .. name
end
print(greet("x"))
```

### `scala`

```scala
// note
object A extends B {
  def f(x: Int): Int = x + 1
  val s: String = "hi"
}
```

### `perl`

```perl
# note
use strict;
sub greet {
  my ($name) = @_;
  return "hi $name";
}
```

### `objectivec`

```objectivec
// note
@interface A : B
@property (nonatomic, strong) NSString *name;
@end
@implementation A
- (void)greet { NSLog(@"hi"); }
@end
```

### `vbnet`

```vbnet
' note
Namespace N
  Public Class A
    Private name As String = "x"
    Public Function F(x As Integer) As Integer
      Return x + 1
    End Function
  End Class
End Namespace
```

### `x86asm`

```x86asm
; note
section .text
global _start
_start:
  mov eax, 1
  int 0x80
```

### `armasm`

```armasm
; note
    AREA app, CODE, READONLY
    ENTRY
start
    MOV r0, #1
    B start
    END
```

### `matlab`

```matlab
% note
function y = square(x)
  y = x.^2;
end
result = square(3);
```

### `groovy`

```groovy
// note
class A extends B {
  def greet(name) { "hi $name" }
  static void main(args) { println "x" }
}
```

### `elixir`

```elixir
# note
defmodule A do
  def greet(name) do
    "hi #{name}"
  end
end
```

### `delphi`

```delphi
{ note }
unit A;
interface
type
  TA = class(TObject)
  private
    F: Integer;
  end;
implementation
end.
```

### `lisp`

```lisp
; note
(defun square (x)
  (* x x))
(defvar *answer* 42)
```

### `erlang`

```erlang
% note
-module(a).
-export([greet/1]).
greet(Name) ->
  io:format("hi ~s~n", [Name]).
```

### `fortran`

```fortran
! note
program main
  implicit none
  integer :: x
  x = 42
  print *, x
end program main
```

### `ada`

```ada
-- note
with Ada.Text_IO;
procedure Main is
  X : Integer := 42;
begin
  Ada.Text_IO.Put_Line ("hi");
end Main;
```

### `fsharp`

```fsharp
// note
module A
let greet name =
  sprintf "hi %s" name
type B() =
  member val X = 1
```

### `ocaml`

```ocaml
(* note *)
let rec f x =
  if x = 0 then 1 else x * f (x - 1)
type t = { name : string }
```

### `prolog`

```prolog
% note
parent(tom, bob).

grandparent(X, Z) :-
  parent(X, Y),
  parent(Y, Z).
```

### `diff`

```diff
--- a/file
+++ b/file
@@ -1,2 +1,2 @@
-one
+two
 context
```

### `less`

```less
// note
@color: #fff;
.btn { color: @color; &:hover { margin: 1px; } }
```

### `scss`

```scss
// note
$color: #fff;
.btn { color: $color; &__icon { margin: 1px; } }
```

### `ini`

```ini
; note
[section]
key=value
other = "quoted"
```

### `makefile`

```makefile
# note
CC = gcc
all: main

main: main.o
	$(CC) -o $@ $<
```

### `plaintext`

```plaintext
just plain text
no tokens here
```

### `graphql`

```graphql
# note
type Query {
  user(id: ID!): User
}
input Filter { name: String }
```

### `wasm`

```wasm
(module
  (func $add (param $a i32) (param $b i32) (result i32)
    local.get $a
    i32.add))
```

## Round 2

### `haskell`

```haskell
-- note
module A where
greet :: String -> String
greet name = "hi " ++ name
```

### `clojure`

```clojure
; note
(defn square [x]
  (* x x))
(def answer 42)
```

### `scheme`

```scheme
; note
(define (square x)
  (* x x))
(display "hi")
```

### `sml`

```sml
(* note *)
fun greet name =
  "hi " ^ name
val x = 42
```

### `crystal`

```crystal
# note
def greet(name : String) : String
  "hi #{name}"
end
x = 42
```

### `nim`

```nim
# note
proc greet(name: string): string =
  result = "hi " & name
var x = 42
```

### `haxe`

```haxe
// note
class A extends B {
  var name:String;
  function f(x:Int):Int { return x + 1; }
}
```

### `d`

```d
// note
import std.stdio;
void main() {
  int x = 42;
  writeln("hi");
}
```

### `tcl`

```tcl
# note
proc greet {name} {
  return "hi $name"
}
set x 42
```

### `smalltalk`

```smalltalk
"note"
Object subclass: #A
  instanceVariableNames: 'name'

greet
  ^ 'hi ', name
```

### `vhdl`

```vhdl
-- note
library ieee;
use ieee.std_logic_1164.all;
entity a is port (clk : in std_logic); end a;
architecture rtl of a is begin end rtl;
```

### `arduino`

```arduino
// note
#include <Arduino.h>
void setup() {
  pinMode(13, OUTPUT);
}
void loop() {
  digitalWrite(13, HIGH);
  delay(100);
}
```

### `processing`

```processing
// note
void setup() {
  size(200, 200);
}
void draw() {
  fill(#ff0000);
  rect(10, 10, 50, 50);
}
```

### `dos`

```dos
@echo off
REM note
if exist file.txt (
  echo hi
) else (
  exit /b 1
)
```

### `autohotkey`

```autohotkey
; note
#Persistent
F1::
  MsgBox, hi
  x := 42
return
```

### `applescript`

```applescript
-- note
tell application "Finder"
  set x to 42
  display dialog "hi"
end tell
```

### `vbscript`

```vbscript
' note
Dim name
name = "x"
Function Greet(n)
  Greet = "hi " & n
End Function
```

### `xquery`

```xquery
(: note :)
let $x := 42
for $i in (1 to 3)
return <item>{$i}</item>
```

### `properties`

```properties
# note
key=value
other = 42
quoted="hi"
```

### `http`

```http
POST /api HTTP/1.1
Host: example.com
Content-Type: application/json

{"a": 1}
```

### `coffeescript`

```coffeescript
# note
greet = (name) ->
  "hi #{name}"
x = 42
```

### `livescript`

```livescript
# note
greet = (name) ->
  "hi #{name}"
x = 42
```

### `pony`

```pony
// note
actor Main
  new create(env: Env) =>
    env.out.print("hi")
```

## Technical batch

### `dockerfile`

```dockerfile
# note
FROM alpine:3
RUN apk add --no-cache curl
COPY app /app
CMD ["/app"]
```

### `cmake`

```cmake
# note
cmake_minimum_required(VERSION 3.20)
project(demo CXX)
add_executable(app main.cpp)
```

### `nix`

```nix
# note
{ pkgs ? import <nixpkgs> {} }:
pkgs.stdenv.mkDerivation {
  name = "demo";
}
```

### `protobuf`

```protobuf
// note
syntax = "proto3";
message A {
  string name = 1;
  repeated int32 ids = 2;
}
```

### `thrift`

```thrift
# note
namespace py demo
struct A {
  1: string name,
  2: i32 count
}
service S { string greet(1: string name) }
```

### `llvm`

```llvm
; note
define i32 @add(i32 %a, i32 %b) {
entry:
  %sum = add i32 %a, %b
  ret i32 %sum
}
```

### `verilog`

```verilog
// note
module add (
  input wire a,
  output wire y
);
  assign y = ~a;
endmodule
```

### `glsl`

```glsl
// note
uniform float time;
void main() {
  gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0);
}
```

### `latex`

```latex
% note
\documentclass{article}
\begin{document}
Hello $x^2$ world.
\end{document}
```

### `awk`

```awk
# note
BEGIN { count = 0 }
{ count += $1 }
END { print "total", count }
```

### `vim`

```vim
" note
set number
function! Greet(name)
  return "hi " . a:name
endfunction
```

### `nginx`

```nginx
# note
server {
  listen 80;
  location / {
    proxy_pass http://app;
  }
}
```

### `apache`

```apache
# note
<VirtualHost *:80>
  ServerName example.com
  DocumentRoot /var/www
</VirtualHost>
```

### `handlebars`

```handlebars
{{! note }}
{{#each items}}
  <li>{{name}}</li>
{{/each}}
```

### `twig`

```twig
{# note #}
{% for item in items %}
  <li>{{ item.name }}</li>
{% endfor %}
```

### `django`

```django
{# note #}
{% for item in items %}
  <li>{{ item.name }}</li>
{% endfor %}
```

### `bnf`

```bnf
<expr> ::= <term> | "x" // note
<term> ::= "number"
```

### `ebnf`

```ebnf
(* note *)
Program = { ImportStatement } , ? special ? , "end" ;
DottedIdentifier = IDENTIFIER , { "." , IDENTIFIER } ;
```

### `abnf`

```abnf
; note
rule = 1*DIGIT [ "-" 2*DIGIT ] %x41-5A
ALPHA = %x41-5A / %x61-7A
```

## AI, statistics and proof

### `julia`

```julia
# note
function greet(name::String)
  return "hi $name"
end
result = 42
```

### `stan`

```stan
// note
data {
  int<lower=1> N;
  array[N] real y;
}
model {
  y ~ normal(0, 1.5);
}
```

### `coq`

```coq
(* note *)
Definition square (x : nat) : nat := x * x.
Theorem add_zero : forall n : nat, n + 0 = n.
Proof.
  intro n. reflexivity.
Qed.
```

### `sas`

```sas
/* note */
data work.scores;
  input name $ score;
  total = score + 10;
  if total > 50 then status = "pass";
run;
```

### `stata`

```stata
* note
use "data.dta", clear
gen total = score + 10
if total > 50 {
  display "pass"
}
regress y x1 x2
```

## Custom grammars

### `modelfile`

```modelfile
# base model
FROM llama3:8b
PARAMETER temperature 0.7
TEMPLATE """{{ .System }}
{{ .Prompt }}"""
SYSTEM "be brief"
```

### `smtlib`

```smtlib
(set-logic QF_UF)
; note
(declare-const x Int)
(assert (= x 42))
(define-fun |my const| () Bool true)
(check-sat)
```

### `metamath`

```metamath
$c ( ) wff |- $.
$v p q $.
wp $f wff p $.
$( comment with $c and wff $)
wff-1 $a wff p $.
```

### `pddl`

```pddl
(define (domain d)
  (:requirements :strips :typing)
  (:types loc)
  (:action move
    :parameters (?from ?to - loc)
    :precondition (at ?from)
    :effect (and (not (at ?from)) (at ?to))))
```

### `lean4`

```lean4
theorem t (n : Nat) : n ≤ Nat.succ n := by
  have h : 1 <= 2 := by sorry
-- Nat -> Nat comment
#check "Nat"
```

### `mermaid`

```mermaid {source}
flowchart TD
  %% note
  start[send end of file] --> check{ok?}
  check -->|yes| done
  subgraph group [My Group]
    done
  end
```

### `baml`

```baml
// note
function Classify(text: string) -> Category {
  prompt #"{{ ctx.output_format }}
{{ text }}"#
}
@@dynamic
type Category { A B }
```

### `gptscript`

```gptscript
name: demo
# note
---
#( block note )#
temperature: 0.7
Greet ${env.USER} now
!echo done

Prose stays plain.
```

### `colang`

```colang
# note
define flow hello
  user express greeting
  bot say "define flow"
  ...
  when not known
```

### `lmql`

```lmql
# note
@lmql.query
def q():
  """Q: hi [WHO]
  A: [GEN(max_tokens=5)]"""
  select WHO
  from "openai/text-davinci-003"
  where STOPS_AT(WHO, "\n")
```

### `isabelle`

```isabelle
theory T
imports Main
begin
(* outer (* inner *) *)
theorem t: "P ⟹ P"
  sorry
end
```

### `agda`

```agda
{-# OPTIONS --safe #-}
-- note
{- outer {- inner -} -}
data Bool : Set where
  true false : Bool
hole : {!!}
```

### `idris`

```idris
||| doc
module A
%default total
{- nested {- x -} -}
interface Show a where
  show : a -> String
```

### `fstar`

```fstar
module A
#set-options "--fuel 2"
(* outer (* inner *) *)
/// doc
val f : x:int -> Lemma (x >= 0)
```

### `tla`

```tla
---- MODULE T ----
EXTENDS Naturals
(* nested (* x *) *)
\* line comment
THEOREM Spec => []Inv
====
```

### `clingo`

```clingo
#show a/1.
% note
a :- not b.
{ c } :- #count { X : d(X) } = 1.
p(1..3).
```
