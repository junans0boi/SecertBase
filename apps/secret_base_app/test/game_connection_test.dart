import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:secret_base_app/core/socket_service.dart';
import 'package:secret_base_app/widgets/game_menu.dart';
import 'package:secret_base_app/widgets/game_scaffold.dart';

void main() {
  late SocketService socket;
  late List<String> sent;
  var connected = true;

  setUp(() {
    socket = SocketService();
    sent = [];
    connected = true;
    socket.linkLost = false;
    socket.gameAckTimeout = const Duration(seconds: 8);
    socket.debugTransportConnected = () => connected;
    socket.debugTransportEmit = (event, payload, ack) => sent.add(event);
  });

  tearDown(() {
    socket.debugTransportConnected = null;
    socket.debugTransportEmit = null;
    socket.linkLost = false;
  });

  const bannerText = '연결이 끊겼어요. 다시 연결하는 중…';

  Widget app() => MaterialApp(
    home: GameMenuListener(
      gameType: 'dice',
      child: GameScaffold(title: '테스트', child: const Text('body')),
    ),
  );

  testWidgets('끊기면 배너가 뜨고 다시 연결되면 사라진다(중첩돼도 하나)', (tester) async {
    await tester.pumpWidget(app());
    expect(find.text(bannerText), findsNothing);

    socket.linkLost = true;
    // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
    socket.notifyListeners();
    await tester.pump();
    expect(find.text(bannerText), findsOneWidget);
    expect(find.text('body'), findsOneWidget);

    socket.linkLost = false;
    // ignore: invalid_use_of_protected_member, invalid_use_of_visible_for_testing_member
    socket.notifyListeners();
    await tester.pump();
    expect(find.text(bannerText), findsNothing);
  });

  test('끊긴 동안에는 emit하지 않고 안내만 한다(재연결 뒤 오래된 입력 재전송 방지)', () {
    connected = false;
    final seq = socket.gameNoticeSeq;
    socket.rollMarble();
    expect(sent, isEmpty);
    expect(socket.gameNoticeSeq, seq + 1);
    expect(socket.gameNotice, contains('연결이 끊겨'));

    connected = true;
    socket.linkLost = true;
    socket.rollMarble();
    expect(sent, isEmpty);

    socket.linkLost = false;
    socket.rollMarble();
    expect(sent, ['game:marble:roll']);
  });

  testWidgets('ack가 오지 않으면 타임아웃 안내, ack가 오면 안내 없음', (tester) async {
    socket.gameAckTimeout = const Duration(seconds: 2);
    final seq = socket.gameNoticeSeq;
    socket.rollMarble();
    await tester.pump(const Duration(seconds: 1));
    expect(socket.gameNoticeSeq, seq);
    await tester.pump(const Duration(seconds: 2));
    expect(socket.gameNoticeSeq, seq + 1);
    expect(socket.gameNotice, contains('응답이 늦어요'));

    // 정상 ack는 타이머를 취소한다.
    socket.debugTransportEmit = (event, payload, ack) => ack({'ok': true});
    final seq2 = socket.gameNoticeSeq;
    socket.rollMarble();
    await tester.pump(const Duration(seconds: 5));
    expect(socket.gameNoticeSeq, seq2);
  });
}
