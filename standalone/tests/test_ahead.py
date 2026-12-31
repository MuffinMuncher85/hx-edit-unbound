"""A link opened before it is asked for (hxhost/transport.py StreamTransport.ahead)."""
import threading
import time

import pytest
from fakefloor import FakeFloor
from hxhost.errors import LinkLost
from hxhost.transport import StreamTransport, Timing

QUICK = Timing(purge=0.05, read=0.01, ahead=0.4)


class Watched:
    """A link that notes what is done with it."""

    def __init__(self, link):
        self.link, self.mtu, self.read_first, self.sent, self.closed = link, link.mtu, 0, 0, 0

    def read(self, timeout):
        self.read_first += not self.sent
        return self.link.read(timeout)

    def write(self, data):
        self.sent += 1
        self.link.write(data)

    def close(self):
        self.closed += 1
        self.link.close()


@pytest.fixture
def opened():
    """(a transport, the links it opened): the first tries fail where `fails` says so."""
    made, floor = [], FakeFloor()

    def open_link():
        if transport.fails:
            transport.fails -= 1
            raise LinkLost('not there')
        made.append(Watched(floor.open_link()))
        return made[-1]
    transport = StreamTransport(open_link, QUICK)
    transport.fails = 0
    yield transport, made
    transport.close()


def soon(done):
    end = time.monotonic() + 5
    while not done():
        assert time.monotonic() < end
        time.sleep(0.005)


def test_connect_takes_the_link_that_is_open(opened):
    transport, made = opened
    transport.ahead()
    soon(lambda: made and made[0].read_first)
    assert made[0].sent == 0 and not transport.connected    # (nothing is said to the Floor before connect())
    transport.connect()
    assert transport.connected and len(made) == 1 and not made[0].closed
    transport.close()
    assert made[0].closed == 1


def test_connect_at_once_still_reads_the_link_empty(opened):
    transport, made = opened
    begun = time.monotonic()
    transport.ahead()
    transport.connect()
    assert time.monotonic() - begun >= QUICK.purge and len(made) == 1 and made[0].read_first


def test_a_link_nobody_takes_is_let_go(opened):
    transport, made = opened
    transport.ahead()
    soon(lambda: made and made[0].closed)
    transport.connect()
    assert transport.connected and len(made) == 2 and not made[1].closed


def test_where_none_could_be_opened_connect_tries_itself(opened):
    transport, made = opened
    transport.fails = 1
    transport.ahead()
    transport.connect()
    assert transport.connected and len(made) == 1
    transport.close()
    transport.fails = 2
    transport.ahead()
    with pytest.raises(LinkLost, match='not there'):
        transport.connect()


def test_close_gives_it_back(opened):
    transport, made = opened
    transport.ahead()
    transport.close()
    assert len(made) == 1 and made[0].closed == 1
    assert not [t for t in threading.enumerate() if t.name == 'floor-ahead']


def test_a_connection_there_is_stays_the_only_one(opened):
    transport, made = opened
    transport.connect()
    transport.ahead()
    assert len(made) == 1 and transport.connected
