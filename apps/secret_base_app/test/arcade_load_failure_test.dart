import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:secret_base_app/screens/arcade/arcade_screen.dart';

void main() {
  testWidgets('잔액·기록 조회가 실패하면 안내가 뜨고 다시 시도로 복구된다', (tester) async {
    tester.view.physicalSize = const Size(390, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);

    var healthy = false;
    var calls = 0;
    final client = MockClient((req) async {
      calls++;
      if (!healthy) throw http.ClientException('offline');
      if (req.url.path.endsWith('/balance')) {
        return http.Response(
          jsonEncode({'balance': 1234, 'last_bonus_date': null}),
          200,
        );
      }
      return http.Response(jsonEncode({'records': {}}), 200);
    });

    await http.runWithClient(() async {
      await tester.pumpWidget(
        const MaterialApp(home: ArcadeScreen(debugToken: 't')),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('arcade_load_failed')), findsOneWidget);
      expect(find.text('다시 시도'), findsOneWidget);

      healthy = true;
      await tester.tap(find.text('다시 시도'));
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('arcade_load_failed')), findsNothing);
      expect(find.text('1234'), findsOneWidget);
      expect(calls, greaterThan(2));
    }, () => client);
  });

  testWidgets('서버가 500을 줘도 안내를 보인다', (tester) async {
    tester.view.physicalSize = const Size(390, 1200);
    tester.view.devicePixelRatio = 1;
    addTearDown(tester.view.reset);
    final client = MockClient((_) async => http.Response('boom', 500));
    await http.runWithClient(() async {
      await tester.pumpWidget(
        const MaterialApp(home: ArcadeScreen(debugToken: 't')),
      );
      await tester.pumpAndSettle();
      expect(find.byKey(const Key('arcade_load_failed')), findsOneWidget);
    }, () => client);
  });
}
